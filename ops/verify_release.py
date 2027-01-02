"""Read the public scratch image as data. Never create a release container."""
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from release import BUNDLE, COMPONENTS, DIGEST, MAX_RELEASE, REPO, ROOT, validate

WORKFLOW = ".github/workflows/playtest.yml"
PACKAGE = REPO.lower() + "/release"
REGISTRY = "https://ghcr.io/v2/" + PACKAGE + "/"
ACCEPT = ", ".join(("application/vnd.oci.image.index.v1+json",
                    "application/vnd.docker.distribution.manifest.list.v2+json",
                    "application/vnd.oci.image.manifest.v1+json",
                    "application/vnd.docker.distribution.manifest.v2+json"))


class Hold(Exception):
    delay = 0


def require(condition, reason):
    if not condition:
        raise Hold(reason)


def command(*args, timeout=90):
    try:
        return subprocess.check_output(args, stderr=subprocess.PIPE, text=True,
                                       timeout=timeout).strip()
    except (OSError, subprocess.SubprocessError) as error:
        problem = Hold("command failed: " + " ".join(args[:2]))
        if re.search(r"rate limit|HTTP 429|too many requests", str(getattr(error, "stderr", "")), re.I):
            problem.delay = 3600
        raise problem from None


def read(request):
    try:
        with urlopen(request, timeout=20) as response:
            data = response.read(1024 * 1024)
            require(len(data) < 1024 * 1024, "oversized registry response")
            return data, response.headers
    except HTTPError as error:
        if error.code == 304:
            return None, {}
        problem = Hold("registry HTTP " + str(error.code))
        if error.code in (403, 429):
            delay = error.headers.get("Retry-After", "")
            problem.delay = int(delay) if delay.isdecimal() else 3600
        raise problem from None


def latest(etag=None):
    token = json.loads(read("https://ghcr.io/token?service=ghcr.io&scope=repository:"
                            + PACKAGE + ":pull")[0])["token"]

    def get(path, digest=None):
        request = Request(REGISTRY + path, headers={"Accept": ACCEPT})
        request.add_unredirected_header("Authorization", "Bearer " + token)
        if digest:
            require(re.fullmatch(DIGEST, digest), "invalid registry digest")
            request.full_url += digest
        elif etag:
            request.add_header("If-None-Match", etag)
        data, headers = read(request)
        if data is not None and digest:
            require("sha256:" + hashlib.sha256(data).hexdigest() == digest, "digest mismatch")
        return data, headers

    data, headers = get("manifests/complete")
    if data is None:
        return etag, None
    tag = headers.get("ETag") or '"' + "sha256:" + hashlib.sha256(data).hexdigest() + '"'
    if tag == etag:
        return tag, None
    manifest = json.loads(data)
    if "manifests" in manifest:
        arm, = [m for m in manifest["manifests"] if m["platform"]["os"] == "linux"
                and m["platform"]["architecture"] == "arm64"]
        manifest = json.loads(get("manifests/", arm["digest"])[0])
    layer, = manifest["layers"]
    blob = get("blobs/", layer["digest"])[0]
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r|*") as archive:
        entry = archive.next()
        require(entry and entry.isfile() and entry.name in ("release.json", "./release.json")
                and entry.size <= MAX_RELEASE, "invalid manifest layer")
        return tag, archive.extractfile(entry).read()


def api(path):
    return json.loads(command("gh", "api", "repos/" + REPO + "/" + path))


def ancestor(base, head):
    if base != head:
        require(api(f"compare/{base}...{head}?per_page=1")["status"] == "ahead",
                "release outside approved history")


def attest(target, commit, name, digest):
    results = json.loads(command(
        "gh", "attestation", "verify", target, "--repo", REPO,
        "--signer-workflow", REPO + "/" + WORKFLOW, "--source-ref", "refs/heads/main",
        "--source-digest", commit, "--deny-self-hosted-runners", "--format", "json"))
    require(any(subject["name"] == name and subject["digest"]["sha256"] == digest
                for result in results for subject in result["verificationResult"]["statement"]["subject"]),
            "wrong attestation subject")


def arm_layers(info):
    rows = info if isinstance(info, list) else [info]
    matches = [row for row in rows
               if row["Descriptor"].get("platform", {}).get("os") == "linux"
               and row["Descriptor"]["platform"].get("architecture") == "arm64"]
    require(len(matches) == 1, "expected linux/arm64 image")
    image = matches[0]
    manifest = image.get("OCIManifest") or image.get("SchemaV2Manifest") or {}
    layers = manifest.get("layers")
    require(isinstance(layers, list) and layers, "missing ARM64 image layers")
    for layer in layers:
        require(re.fullmatch(DIGEST, layer.get("digest", "")) and
                type(layer.get("size")) is int and layer["size"] > 0, "invalid image layer")
        yield layer["digest"], layer["size"]


def verify(raw, floor):
    release = json.loads(raw)
    validate(release)
    sha = release["commit"]
    require(all(type(release[k]) is int for k in ("version", "run", "attempt")), "invalid run")
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "release.json"
        path.write_bytes(raw)
        attest(str(path), sha, path.name, hashlib.sha256(raw).hexdigest())
    run = api("actions/runs/{run}/attempts/{attempt}".format(**release))
    require(run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["id"] == release["run"] and run["run_attempt"] == release["attempt"]
            and run["path"] == WORKFLOW and run["head_branch"] == "main"
            and run["event"] == "push" and run["head_sha"] == sha
            and run["status"] == "completed" and run["conclusion"] == "success",
            "expected successful main publication")
    branch = api("branches/main")
    require(branch["protected"] is True, "main unprotected")
    ancestor(sha, branch["commit"]["sha"])
    if floor:
        ancestor(floor, sha)
    refs = {}
    layers = {}
    for component in COMPONENTS:
        item = release[component]
        ancestor(item["commit"], sha)
        name = ROOT + "/" + component
        ref = refs[component] = name + "@" + item["digest"]
        attest("oci://" + ref, item["commit"], name, item["digest"][7:])
        info = json.loads(command("docker", "manifest", "inspect", "--verbose", ref))
        for digest, size in arm_layers(info):
            require(layers.setdefault(digest, size) == size, "conflicting image layer sizes")
    files = release.get("bundle")
    require(isinstance(files, dict) and set(files) == set(BUNDLE) and
            all(isinstance(source, str) and source.strip() for source in files.values()),
            "missing or invalid controller bundle")
    number = run.get("run_number")
    return dict(commit=sha, bundle=files, manual=release["manual"], run=release["run"], attempt=release["attempt"],
                build=number if type(number) is int and number > 0 else None,
                layer_bytes=sum(layers.values()),
                refs=dict(refs, worker=refs["backend"], bots=refs["backend"]))
