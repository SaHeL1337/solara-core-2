"""Plan from a verified complete release. Only promote after signing its successor."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

REPO = "SaHeL1337/solara-core-2"
ROOT = "ghcr.io/" + REPO.lower()
COMPONENTS = ("frontend", "backend")
DIGEST = r"sha256:[0-9a-f]{64}"
COMMIT = r"[0-9a-f]{40}"
# Public source only. The installer, verifier and machine configuration stay local.
BUNDLE = ("ops/deploy.py", "ops/monitor.py", "ops/release_status.py",
          "ops/patch_notes.py", "backend/prisma/schema.prisma")
MAX_RELEASE = 256 * 1024


def source(commit, path):
    mode = output("git", "ls-tree", commit, "--", path)
    if not mode.startswith(("100644 blob ", "100755 blob ")):
        raise ValueError("Missing or non-regular release source: " + path)
    return subprocess.check_output(["git", "show", commit + ":" + path]).decode()


def bundle(commit):
    return {path: source(commit, path) for path in BUNDLE}


def groups(path):
    # Mirror the runtime COPYs and .dockerignore. Tools and migrations are gated separately.
    if path.startswith(("frontend/", "backend/")) and (
            Path(path).name.startswith(".env") or path.endswith(
                (".env", ".pem", ".key", ".p12", ".pfx", "/private_key.json"))):
        return
    if path.startswith(("ops/", "nginx/", "backend/prisma/", "backend/src/scripts/",
                        "backend/migrations/", "migrations/")) or path in (
            "backend/reset.ts", "backend/prisma.config.ts") or re.fullmatch(
                r"(docker-)?compose(\..*)?\.ya?ml", path):
        if path not in BUNDLE and not path.endswith(".md") and not re.fullmatch(r"ops/test_\w+\.py", path):
            yield "manual"
    component, _, name = path.partition("/")
    if component not in COMPONENTS:
        return
    if name in ("Dockerfile", ".dockerignore", "package.json", "package-lock.json", "tsconfig.json"):
        yield component
    elif component == "frontend":
        if name.startswith(("public/", "src/")) or name in ("vite.config.ts", "index.html", "static.conf"):
            yield component
    elif name in ("tsconfig.build.json", "prisma/schema.prisma"):
        yield component
    elif name.startswith("src/") and not name.startswith(("src/generated/", "src/tests/")):
        if name.endswith((".test.ts", ".md")) or name == "src/test_get_user.ts":
            return
        if not name.startswith("src/scripts/") or name in (
                "src/scripts/repair-colonies.ts", "src/scripts/reshape-galaxy.ts",
                "src/scripts/upgrade-storage.ts", "src/scripts/upgrade-market-room.ts"):
            yield component


def fingerprints(tree, key):
    hashes = {name: hashlib.sha256() for name in (*COMPONENTS, "manual")}
    hashes["frontend"].update(key.encode() + b"\0")
    for record in tree.split(b"\0"):
        if record:
            path = record.split(b"\t", 1)[1].decode()
            for group in groups(path):
                hashes[group].update(record + b"\0")
    return {name: "sha256:" + h.hexdigest() for name, h in hashes.items()}


def validate(release):
    if (release["version"] != 1 or release["repository"] != REPO
            or not re.fullmatch(COMMIT, release["commit"])
            or not re.fullmatch(DIGEST, release["manual"])
            or not all(isinstance(release[k], int) and release[k] > 0 for k in ("run", "attempt"))):
        raise ValueError("Invalid release metadata")
    for name in COMPONENTS:
        image = release[name]
        if (not re.fullmatch(COMMIT, image["commit"])
                or not re.fullmatch(DIGEST, image["inputs"])
                or not re.fullmatch(DIGEST, image["digest"])):
            raise ValueError("Invalid " + name)


def plan(previous, inputs, commit, run, attempt, sources=None):
    release = dict(version=1, repository=REPO, commit=commit, run=run, attempt=attempt,
                   manual=inputs["manual"])
    if sources is not None:
        release["bundle"] = sources
    builds = []
    if previous is not None:
        validate(previous)
    for name in COMPONENTS:
        if previous is not None and previous[name]["inputs"] == inputs[name]:
            release[name] = previous[name]
        else:
            builds.append(name)
            release[name] = dict(commit=commit, inputs=inputs[name])
    if not builds and previous["manual"] == release["manual"] and previous.get("bundle") == sources:
        return None, []
    return release, builds


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def docker(*args):
    subprocess.run(["docker", *args], check=True)


def current(commit):
    repo = json.loads(output("gh", "api", f"repos/{REPO}"))
    branch = json.loads(output("gh", "api", f"repos/{REPO}/branches/main"))
    return repo["visibility"] == "public" and branch["protected"] and branch["commit"]["sha"] == commit


def baseline(commit):
    if os.getenv("BOOTSTRAP_SHA") == commit:
        return None
    ref = ROOT + "/release:complete"
    docker("pull", ref)
    container = output("docker", "create", ref, "/unused")
    try:
        docker("cp", container + ":/release.json", "previous.json")
    finally:
        docker("rm", container)
    output("gh", "attestation", "verify", "previous.json", "--repo", REPO,
           "--signer-workflow", REPO + "/.github/workflows/playtest.yml",
           "--source-ref", "refs/heads/main", "--deny-self-hosted-runners")
    previous = json.loads(Path("previous.json").read_bytes())
    validate(previous)
    return previous


def build(name, tag):
    options = (["--target", "runtime"] if name == "backend" else
               ["--build-arg", "VITE_CLERK_PUBLISHABLE_KEY"])
    docker("build", "--platform", "linux/arm64", "--label",
           "org.opencontainers.image.source=https://github.com/" + REPO,
           *options, "-t", tag, name)
    subprocess.run(["bash", ".github/release/smoke.sh", name, tag], check=True)


def push(tag):
    result = output("docker", "push", tag)
    match = re.search(r"digest: (" + DIGEST + r")\b", result)
    if not match:
        raise ValueError("Missing push digest for " + tag)
    return match[1]


def prepare(commit):
    key = os.environ["VITE_CLERK_PUBLISHABLE_KEY"]
    if not re.fullmatch(r"pk_(live|test)_[a-zA-Z0-9_=-]+", key):
        raise ValueError("Configure the public Clerk publishable key")
    tree = subprocess.check_output(["git", "ls-tree", "-rz", "HEAD"])
    release, builds = plan(baseline(commit), fingerprints(tree, key), commit,
                           int(os.environ["GITHUB_RUN_ID"]), int(os.environ["GITHUB_RUN_ATTEMPT"]),
                           bundle(commit))
    if not release:
        summary(commit + " — unchanged inputs, no publication")
        return
    for name in builds:
        build(name, f"{ROOT}/{name}:{commit}")
    for name in COMPONENTS:
        image = release[name]
        if name in builds:
            image["digest"] = push(f"{ROOT}/{name}:{commit}")
        docker("pull", "--platform", "linux/arm64", f"{ROOT}/{name}@{image['digest']}")
    validate(release)
    raw = (json.dumps(release, indent=2) + "\n").encode()
    if len(raw) > MAX_RELEASE:
        raise ValueError("Release exceeds host verifier size limit")
    Path("release.json").write_bytes(raw)
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print("ready=true", file=out)
        for name in builds:
            print(name + "=" + release[name]["digest"], file=out)


def summary(message):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        print(message, file=out)


def promote(commit):
    release = json.loads(Path("release.json").read_bytes())
    validate(release)
    tag = ROOT + "/release:" + commit
    # Only the signed manifest enters the build context, including its fixed public source list.
    context = Path(os.environ["RUNNER_TEMP"]) / "manifest"
    context.mkdir()
    (context / "release.json").write_bytes(Path("release.json").read_bytes())
    (context / "Dockerfile").write_text("FROM scratch\nCOPY release.json /release.json\n")
    docker("build", "--label", "org.opencontainers.image.source=https://github.com/" + REPO,
           "-t", tag, str(context))
    digest = push(tag)
    latest = ROOT + "/release:complete"
    docker("tag", tag, latest)
    if not current(commit):
        raise RuntimeError("Main or repository protection changed before promotion")
    docker("push", latest)
    summary(f"### Released {commit}\n\nManifest `{ROOT}/release@{digest}`\n\n" +
            "\n\n".join(f"{name} `{release[name]['digest']}`" for name in COMPONENTS) +
            f"\n\nRequired manual baseline `{release['manual']}`")


if __name__ == "__main__":
    sha = os.environ["GITHUB_SHA"]
    if not current(sha):
        summary("Skipping stale or ineligible push " + sha)
    elif sys.argv[1] == "prepare":
        prepare(sha)
    elif sys.argv[1] == "promote":
        promote(sha)
