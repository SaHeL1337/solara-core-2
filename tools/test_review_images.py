import os
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zlib

from review_images import REF, git, png, publish


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


HEADER = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">II5B", 1, 1, 8, 2, 0, 0, 0))
PIXELS = chunk(b"IDAT", zlib.compress(bytes(4))) + chunk(b"IEND", b"")


class Reviews(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)
        self.path = Path("example.png")

    def test_bad_inputs(self):
        with self.assertRaises(ValueError):
            png(self.path)
        for data in (b"secret", HEADER + PIXELS + b"more",
                     HEADER + chunk(b"tEXt", b"private") + PIXELS, HEADER):
            self.path.write_bytes(data)
            with self.assertRaises(ValueError):
                png(self.path)

    def test_isolated_publication_and_retry(self):
        git("init", "-q", "--bare", "images.git")
        git("init", "-q", "-b", "issue/1")
        git("config", "user.name", "Playtest")
        git("config", "user.email", "test@example.org")
        git("remote", "add", "origin", str(Path("images.git").resolve()))
        git("commit", "-q", "--allow-empty", "-m", "game")
        revision = git("rev-parse", "HEAD")
        self.path.write_bytes(HEADER + PIXELS)
        git("add", "example.png")
        before = git("write-tree")
        images = {"desktop": png(self.path), "mobile": png(self.path)}
        text = publish(images, revision, "Map")
        self.assertIn("Map on desktop", text)
        self.assertIn("Map on mobile", text)
        self.assertEqual(publish(images, revision, "Map"), text)
        newer = publish(images, "a" * 40, "New")
        self.assertNotEqual(text, newer)
        self.assertEqual(git("rev-parse", "HEAD"), revision)
        self.assertEqual(git("write-tree"), before)
        files = git("--git-dir=images.git", "ls-tree", "-r", "--name-only", REF).splitlines()
        self.assertEqual(len(files), 4)
        self.assertTrue(all(f.endswith(("/desktop.png", "/mobile.png")) for f in files))

    def test_upload_error_propagates(self):
        with patch("review_images.git", side_effect=subprocess.CalledProcessError(1, "git")):
            with self.assertRaises(subprocess.CalledProcessError):
                publish({}, "a" * 40, "Map")
