"""Publish manually reviewed PNGs from an isolated playtest. Never run from CI."""
import argparse
import os
from pathlib import Path
import re
import struct
import subprocess
import tempfile
import zlib

REPO = "SaHeL1337/solara-core-2"
REF = "refs/heads/review-images"


def png(path):
    """Accept Playwright PNGs only. Reject metadata, truncation and extra payloads."""
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 8 * 1024**2:
        raise ValueError("Expected a regular PNG file up to 8 MiB")
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Expected a PNG")
    pos = 8
    size = None
    pixels = False
    while pos + 12 <= len(data):
        length, kind = struct.unpack_from(">I4s", data, pos)
        end = pos + 8 + length
        if end + 4 > len(data) or zlib.crc32(data[pos + 4:end]) != struct.unpack_from(">I", data, end)[0]:
            raise ValueError("Damaged PNG")
        if kind == b"IHDR" and pos == 8 and length == 13:
            size = struct.unpack_from(">II", data, pos + 8)
        elif kind == b"IDAT" and size:
            pixels = True
        elif kind == b"IEND" and pixels and not length and end + 4 == len(data):
            return data, size
        elif kind not in (b"sRGB", b"gAMA", b"cHRM", b"pHYs"):
            raise ValueError("Unexpected PNG data. Capture a clean browser screenshot.")
        pos = end + 4
    raise ValueError("Incomplete PNG")


def git(*args, data=None, env=None):
    return subprocess.check_output(["git", *args], input=data, env=env).decode().strip()


def publish(images, revision, caption):
    # Use a private index and a separate history. Never check out the image
    # branch, include application files, or change the current worktree.
    remote = git("ls-remote", "--refs", "origin", REF)
    parent = remote.split()[0] if remote else None
    if parent:
        git("fetch", "--no-tags", "--no-write-fetch-head", "origin", parent)
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(tmp) / "index"))
        git("read-tree", parent or "--empty", env=env)
        for label, (data, _) in images.items():
            blob = git("hash-object", "-w", "--stdin", data=data)
            git("update-index", "--add", "--cacheinfo", "100644", blob,
                f"{revision}/{label}.png", env=env)
        tree = git("write-tree", env=env)
    if parent and tree == git("rev-parse", parent + "^{tree}"):
        commit = parent
    else:
        commit = git("commit-tree", tree, *(["-p", parent] if parent else []),
                     "-m", "Review images for " + revision[:10])
        # A concurrent upload causes a non-fast-forward rejection. Retry the
        # whole command against the new parent instead of overwriting it.
        git("push", "origin", commit + ":" + REF)
    lines = ["<!-- solara-ui-preview -->", f"**{caption}** · `{revision[:10]}`"]
    for label, (_, (width, height)) in images.items():
        url = f"https://raw.githubusercontent.com/{REPO}/{commit}/{revision}/{label}.png"
        lines.extend(["", f"**{label.capitalize()}** · {width} × {height}", "",
                      f"[![{caption} on {label}]({url})]({url})"])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reviewed-public", action="store_true", required=True,
                        help="I inspected each image and caption for private data")
    parser.add_argument("--caption", required=True)
    parser.add_argument("--desktop", type=Path)
    parser.add_argument("--mobile", type=Path)
    args = parser.parse_args()
    if os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"):
        parser.error("Publish manually from a trusted checkout")
    if git("remote", "get-url", "--push", "origin").removesuffix(".git") not in (
        f"https://github.com/{REPO}", f"git@github.com:{REPO}"
    ):
        parser.error("Unexpected push destination")
    if not re.fullmatch(r"[\w .,‘’'()–—-]{1,120}", args.caption):
        parser.error("Use a short plain text caption")
    images = {k: png(path) for k, path in (("desktop", args.desktop), ("mobile", args.mobile)) if path}
    if not images:
        parser.error("Provide at least one reviewed PNG")
    print(publish(images, git("rev-parse", "HEAD"), args.caption))


if __name__ == "__main__":
    main()
