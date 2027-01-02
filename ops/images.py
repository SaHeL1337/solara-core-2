#!/usr/bin/env python3
"""Compare registry manifests with local images. Never replace a running service."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess

DIRECTORY = Path("/var/lib/solara-monitor")
IMAGES = {
    "node:26-bookworm": [],
    "node:26-bookworm-slim": ["backend", "worker", "bots"],
    "nginx:latest": ["frontend", "nginx"],
    "postgres:15": ["db"],
    "certbot/certbot:latest": ["certbot"],
    "dpage/pgadmin4:latest": ["pgadmin"],
}


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=120).strip()


def layers(image):
    return json.loads(docker("image", "inspect", "-f", "{{json .RootFS.Layers}}", image))


def check(image):
    try:
        arch = docker("image", "inspect", "-f", "{{.Architecture}}", image)
        local = docker("image", "inspect", "-f", "{{.Id}}", image)
        manifests = json.loads(docker("manifest", "inspect", "--verbose", image))
        if isinstance(manifests, dict):
            manifests = [manifests]
        target = next(item for item in manifests
                      if item["Descriptor"]["platform"]["architecture"] == arch
                      and item["Descriptor"]["platform"]["os"] == "linux")
        manifest = target.get("OCIManifest") or target["SchemaV2Manifest"]
        if manifest["config"]["digest"] != local:
            return f"{image} upstream image changed. Review before deployment."
        base = layers(image)
        for service in IMAGES[image]:
            live = docker("inspect", "-f", "{{.Image}}", "solara-core-" + service + "-1")
            if layers(live)[:len(base)] != base:
                return f"{image} local base differs from the running {service} image."
        return ""
    except (OSError, KeyError, TypeError, ValueError, StopIteration, subprocess.SubprocessError):
        return f"Check failed for {image}"


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as pool:
        messages = list(filter(None, pool.map(check, IMAGES)))
    tmp = DIRECTORY / "updates.tmp"
    tmp.write_text("".join(line + "\n" for line in messages))
    tmp.replace(DIRECTORY / "updates")
    print("\n".join(messages) or "All monitored container images are current.")
    if any(line.startswith("Check failed") for line in messages):
        raise SystemExit(1)
