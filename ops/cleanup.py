#!/usr/bin/env python3
"""Preview by default. Manage only known Solara builds and old dangling images."""
import argparse
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
import fcntl
import json
import shutil
from pathlib import Path
import re
import subprocess

REPOS = {"solara-core-" + s for s in ("frontend", "nginx", "backend", "worker", "bots", "api")}
# Historical feature builds made before the dev- naming convention.
LEGACY = set("""static verify candidate refresh empire zoom asteroids bonuses rates battery
alerts npcs conquest launches progression settlement landscapes colony fields overview
mapfix mining scans wiki rifts""".split())


@dataclass(frozen=True)
class Image:
    ident: str
    created: datetime
    tags: tuple
    component: str = ""
    pinned: bool = False


def plan(images, referenced, dangling, now, initial=False):
    """Select distinct, unused builds. Unknown, pinned and mixed tags stay intact."""
    kept = {}
    selected = []
    for image in sorted(images, key=lambda i: (i.created, i.ident), reverse=True):
        if image.ident in referenced or image.pinned:
            continue
        age = now - image.created
        if image.tags:
            refs = [tag.rsplit(":", 1) for tag in image.tags]
            if any(len(r) != 2 or r[0] not in REPOS or
                   not (r[1] in LEGACY or r[1].startswith("dev-")) for r in refs):
                continue
            groups = {r[0] for r in refs}
            grace = timedelta() if initial and all(r[1] in LEGACY for r in refs) else timedelta(days=1)
        elif image.ident in dangling:
            if image.component not in ("frontend", "backend", "nginx", "builder"):
                # Preserve the prior 30-day policy for unclassified Docker images.
                if age >= timedelta(days=30):
                    selected.append(image)
                continue
            groups = {"untagged-" + image.component}
            grace = timedelta(days=1)
        else:
            continue
        if any(kept.get(group, 0) < 2 for group in groups):
            for group in groups:
                kept[group] = kept.get(group, 0) + 1
            continue
        if age >= grace:
            selected.append(image)
    return selected


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=120).strip()


def referenced():
    ids = docker("ps", "-aq", "--no-trunc").split()
    if not ids:
        raise RuntimeError("No containers found, skipping cleanup")
    return set(docker("inspect", "--type", "container", "-f", "{{.Image}}", *ids).split())


def inspect(ids):
    images = []
    fmt = '{{.Id}} {{.Created}} {{json .RepoTags}} {{json (index .Config "Labels")}}'
    for pos in range(0, len(ids), 100):
        for row in docker("image", "inspect", "-f", fmt, *ids[pos:pos+100]).splitlines():
            ident, created, tags, raw = row.split(" ", 3)
            labels = json.loads(raw) or {}
            images.append(Image(ident, datetime.fromisoformat(created.replace("Z", "+00:00")),
                                tuple(sorted(json.loads(tags) or [])), labels.get("de.solara.component", ""),
                                labels.get("de.solara.keep", "").lower() in ("1", "yes", "true")))
    return images


DEPLOY = Path("/var/lib/solara-deploy")


def release_plan(state, images, refs, used):
    retained = [state["live"], *state["history"]]
    keep = {ref for item in retained for ref in item["refs"].values()}
    protected = used | {i for item in retained for i in item["ids"].values()}
    by_id = {image.ident: image for image in images}
    for ref in sorted(set(state["managed"]) - keep):
        if not re.fullmatch(r"solara-local:[0-9a-f]{64}|ghcr\.io/sahel1337/solara-core-2/"
                            r"(frontend|backend)@sha256:[0-9a-f]{64}", ref):
            continue
        image = by_id.get(refs.get(ref))
        if image and image.ident not in protected and not image.pinned and not set(image.tags) - {ref}:
            yield ref, image


def release_cleanup(images, apply):
    path = DEPLOY / "state.json"
    if not path.exists():
        return set()
    state = json.loads(path.read_text())
    refs = {}
    rows = docker("image", "ls", "--no-trunc", "--digests", "--format",
                  "{{.Repository}} {{.Tag}} {{.Digest}} {{.ID}}")
    for row in rows.splitlines():
        repo, tag, digest, ident = row.split()
        refs[repo + ":" + tag] = refs[repo + "@" + digest] = ident
    if not (DEPLOY / "switching").exists():
        for ref, image in release_plan(state, images, refs, referenced()):
            print("Remove" if apply else "Would remove", ref, flush=True)
            if apply:
                if image.ident in referenced() or inspect([ref]) != [image]:
                    raise RuntimeError("Release references changed")
                docker("image", "rm", ref)
    return {i for item in [state["live"], *state["history"]] for i in item["ids"].values()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--initial", action="store_true", help="Allow recent historical feature tags once")
    args = parser.parse_args()
    with open("/run/lock/solara-images.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        ids = set(docker("image", "ls", "--no-trunc", "-q").split())
        dangling = set(docker("image", "ls", "--filter", "dangling=true", "--no-trunc", "-q").split())
        images = inspect(sorted(ids | dangling))
        protected = release_cleanup(images, args.apply)
        candidates = plan(images, protected | referenced(), dangling, datetime.now(timezone.utc), args.initial)
        before = shutil.disk_usage("/var/lib/docker").free
        for image in candidates:
            print("Remove" if args.apply else "Would remove", image.ident[7:19], *image.tags, flush=True)
            if args.apply:
                # Revalidate tags and stopped-container references immediately before deletion.
                if image.ident in referenced() or inspect([image.ident]) != [image]:
                    raise RuntimeError("Image references changed. Stopping cleanup.")
                docker("image", "rm", *(image.tags or (image.ident,)))
        print(len(candidates), "eligible images")
        if args.apply:
            delta = shutil.disk_usage("/var/lib/docker").free - before
            print(f"Change in disk space available: {delta / 2**20:.1f} MiB")


if __name__ == "__main__":
    main()
