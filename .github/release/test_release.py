import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release as r

SHA = "a" * 40
NEXT = "b" * 40
KEY = "pk_test_example"
TREE = b"1\tbackend/src/server.ts\x002\tfrontend/src/main.tsx\0"
FIXTURE = Path(__file__).with_name("fixture.json")


def inputs(path="", key=KEY):
    return r.fingerprints(TREE + b"3\t" + path.encode() + b"\0", key)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.previous = json.loads(FIXTURE.read_bytes())

    def test_bootstrap(self):
        release, builds = r.plan(None, inputs(), SHA, 100, 1)
        self.assertEqual(builds, ["frontend", "backend"])
        for name in builds:
            release[name]["digest"] = self.previous[name]["digest"]
        self.assertEqual(release, self.previous)
        r.validate(release)

    def test_unchanged(self):
        for path in ("", "README.md", "ops/README.md", "backend/src/tests/setup.ts",
                     "backend/src/modules/bots/README.md", "frontend/public/config.env",
                     "frontend/node_modules/example", "backend/src/example.test.ts"):
            self.assertEqual(r.plan(self.previous, inputs(path), NEXT, 101, 1), (None, []))

    def test_components(self):
        for path, changed in (("backend/package-lock.json", "backend"),
                              ("backend/src/new.ts", "backend"),
                              ("frontend/.dockerignore", "frontend"),
                              ("frontend/static.conf", "frontend"),
                              ("frontend/public/icon.png", "frontend")):
            release, builds = r.plan(self.previous, inputs(path), NEXT, 101, 1)
            self.assertEqual(builds, [changed])
            other = "backend" if changed == "frontend" else "frontend"
            self.assertEqual(release[other], self.previous[other])
            with self.assertRaises(KeyError):
                r.validate(release)
        self.assertEqual(r.plan(self.previous, inputs(key="new"), NEXT, 101, 1)[1], ["frontend"])

    def test_manual_baseline(self):
        for path in ("backend/prisma/upgrade.sql", "backend/src/scripts/populate_asteroids.ts",
                     "nginx/nginx.conf", "ops/systemd/example", "docker-compose.yml"):
            release, builds = r.plan(self.previous, inputs(path), NEXT, 101, 1)
            self.assertEqual(builds, [])
            self.assertNotEqual(release["manual"], self.previous["manual"])
        schema = inputs("backend/prisma/schema.prisma")
        release, builds = r.plan(self.previous, schema, NEXT, 101, 1)
        self.assertEqual(builds, ["backend"])
        release["backend"]["digest"] = "sha256:" + "4" * 64
        schema["frontend"] = inputs("frontend/src/new.tsx")["frontend"]
        later, builds = r.plan(release, schema, "c" * 40, 102, 1)
        self.assertEqual(builds, ["frontend"])
        self.assertEqual(later["manual"], self.previous["manual"])
        self.assertEqual(later["manual"], release["manual"])

    def test_controller_only_and_unchanged_sources(self):
        for path in (*r.BUNDLE, "ops/test_bootstrap.py"):
            self.assertEqual(inputs(path)["manual"], self.previous["manual"])
        for path in ("ops/bootstrap.py", "ops/verify_release.py", "ops/solara.nft",
                     "ops/backup", "ops/systemd/solara-deploy.service"):
            self.assertNotEqual(inputs(path)["manual"], self.previous["manual"])
        files = dict.fromkeys(r.BUNDLE, "source")
        first, builds = r.plan(self.previous, inputs(), NEXT, 101, 1, files)
        self.assertEqual(builds, [])
        self.assertEqual(r.plan(first, inputs(), NEXT, 102, 1, files), (None, []))
        newer = {**files, "ops/deploy.py": "changed"}
        second, builds = r.plan(first, inputs(), NEXT, 103, 1, newer)
        self.assertEqual(builds, [])
        self.assertEqual(second["bundle"], newer)
        self.assertEqual(second["backend"], first["backend"])

    def test_fixed_regular_sources_only(self):
        with patch.object(r, "output", return_value="120000 blob fake"):
            with self.assertRaises(ValueError):
                r.bundle(SHA)
        with patch.object(r, "output", return_value="100644 blob fake"), \
                patch.object(r.subprocess, "check_output", return_value=b"source") as git:
            files = r.bundle(SHA)
            self.assertEqual(set(files), {"ops/deploy.py", "ops/monitor.py", "ops/patch_notes.py",
                                          "ops/release_status.py", "backend/prisma/schema.prisma"})
            self.assertEqual([call.args[0][-1] for call in git.call_args_list],
                             [SHA + ":" + path for path in files])

    def test_partial_upload_then_docs(self):
        changed = TREE + b"4\tbackend/src/new.ts\0"
        with patch.dict(os.environ, VITE_CLERK_PUBLISHABLE_KEY=KEY, GITHUB_RUN_ID="101",
                        GITHUB_RUN_ATTEMPT="1"), patch.object(r, "baseline", return_value=self.previous), \
                patch.object(r.subprocess, "check_output", return_value=changed), \
                patch.object(r, "bundle", return_value={}), patch.object(r, "build"), patch.object(r, "docker"), \
                patch.object(r, "push", side_effect=RuntimeError("upload failed")):
            with self.assertRaisesRegex(RuntimeError, "upload failed"):
                r.prepare(NEXT)
        docs = r.fingerprints(changed + b"5\tREADME.md\0", KEY)
        self.assertEqual(r.plan(self.previous, docs, "c" * 40, 102, 1)[1], ["backend"])

    def test_stale_promotion(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, RUNNER_TEMP=tmp), \
                patch.object(r, "docker") as docker, patch.object(r, "push"), \
                patch.object(r, "output", side_effect=['{"visibility":"public"}',
                    json.dumps({"protected": True, "commit": {"sha": NEXT}})]):
            original = Path.cwd()
            data = FIXTURE.read_bytes()
            try:
                os.chdir(tmp)
                Path("release.json").write_bytes(data)
                with self.assertRaisesRegex(RuntimeError, "before promotion"):
                    r.promote(SHA)
                self.assertFalse(any(call.args[0] == "push" for call in docker.call_args_list))
            finally:
                os.chdir(original)
