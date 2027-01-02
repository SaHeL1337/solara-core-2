import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch
import sys

RELEASE = Path(__file__).resolve().parents[1] / ".github/release"
sys.path.insert(0, str(RELEASE))
import cleanup
import deploy as d
import verify_release as v

RAW = json.dumps(dict(json.loads((RELEASE / "fixture.json").read_bytes()),
                      bundle=dict.fromkeys(v.BUNDLE, "test"))).encode()
FIXTURE = json.loads(RAW)
SHA = FIXTURE["commit"]
OLD = "0" * 40
BASE = FIXTURE["manual"]


class Verification(unittest.TestCase):
    def setUp(self):
        run = dict(repository=dict(full_name=v.REPO), head_repository=dict(full_name=v.REPO),
                   id=100, run_attempt=1, run_number=33, path=v.WORKFLOW, head_branch="main", event="push",
                   head_sha=SHA, status="completed", conclusion="success")
        self.run = run
        self.api = patch.object(v, "api", side_effect=lambda path:
                                run if path.startswith("actions") else
                                dict(protected=True, commit=dict(sha=SHA), status="ahead")).start()
        self.manifest = dict(Descriptor=dict(platform=dict(os="linux", architecture="arm64")),
                             OCIManifest=dict(layers=[dict(digest="sha256:" + "0" * 64, size=100)]))
        self.command = patch.object(v, "command", return_value=json.dumps(self.manifest)).start()
        self.attest = patch.object(v, "attest").start()
        self.addCleanup(patch.stopall)

    def test_allowed_images(self):
        other = dict(Descriptor=dict(platform=dict(os="linux", architecture="amd64")))
        layers = self.manifest["OCIManifest"]["layers"]
        second = dict(Descriptor=self.manifest["Descriptor"], SchemaV2Manifest=dict(
            layers=layers + [dict(digest="sha256:" + "1" * 64, size=200)]))
        self.command.side_effect = [json.dumps([other, self.manifest]), json.dumps(second)]
        target = v.verify(RAW, OLD)
        self.assertEqual((target["build"], target["run"], target["attempt"]), (33, 100, 1))
        self.assertEqual(self.attest.call_count, 3)
        self.assertEqual(target["layer_bytes"], 300)
        for service, ref in target["refs"].items():
            name = "frontend" if service == "frontend" else "backend"
            self.assertEqual(ref, v.ROOT + "/" + name + "@" + FIXTURE[name]["digest"])

    def test_missing_or_invalid_sizes_block_pulls(self):
        for size in (0, -1, True, None, "100"):
            self.manifest["OCIManifest"]["layers"][0]["size"] = size
            with self.subTest(size=size), self.assertRaises(v.Hold):
                list(v.arm_layers(self.manifest))
        del self.manifest["OCIManifest"]
        with self.assertRaises(v.Hold):
            list(v.arm_layers(self.manifest))

    def test_untrusted(self):
        self.attest.side_effect = v.Hold("bad provenance")
        with self.assertRaises(v.Hold):
            v.verify(RAW, OLD)
        self.attest.side_effect = None
        for key, bad in dict(event="pull_request", head_sha=OLD, conclusion="failure",
                             path="other", head_branch="test").items():
            with patch.dict(self.run, {key: bad}), self.assertRaises(v.Hold):
                v.verify(RAW, OLD)
        self.command.return_value = self.command.return_value.replace("arm64", "amd64")
        with self.assertRaises(v.Hold):
            v.verify(RAW, OLD)

    def test_reject_incomplete_or_extra_controller_sources(self):
        for files in (None, {}, dict(FIXTURE["bundle"], **{"../other": "bad"}),
                      dict(FIXTURE["bundle"], **{"ops/monitor.py": 1})):
            with self.assertRaisesRegex(v.Hold, "bundle"):
                v.verify(json.dumps(dict(FIXTURE, bundle=files)).encode(), OLD)

    def test_regression(self):
        self.api.side_effect = None
        self.api.return_value = {"status": "behind"}
        with self.assertRaises(v.Hold):
            v.ancestor(SHA, OLD)


class Headroom(unittest.TestCase):
    def test_reserve_scales_with_database_and_layers(self):
        gib = d.GIB
        for db, layers, minimum in (
            (gib // 5, 200_000_000, 4 * gib + 2 * (gib // 5)),
            (gib // 2, gib, 7 * gib),
            (gib // 2, None, 3 * gib),
        ):
            disk = SimpleNamespace(free=minimum)
            with self.subTest(db=db, layers=layers), patch.object(d, "compose", return_value=str(db)), \
                    patch.object(d.shutil, "disk_usage", return_value=disk) as usage:
                d.headroom(layers)
                self.assertEqual(usage.call_count, 3)
                disk.free -= 1
                with self.assertRaisesRegex(d.Hold, "GiB required"):
                    d.headroom(layers)


class Deployment(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.addCleanup(patch.stopall)
        patch.object(d, "STATE", Path(directory.name)).start()
        patch.object(d, "DISCORD", Path(directory.name)).start()
        ids = dict.fromkeys(d.SERVICES, OLD)
        self.state = dict(live=dict(ids=ids, refs=ids, manual=BASE, commit=OLD), history=[],
                          baseline=BASE, managed=[], floor=OLD, paused=False)
        new = dict(ids, frontend=SHA)
        self.target = dict(ids=new, refs=new, manual=BASE, commit=SHA, layer_bytes=123)
        for name in ("latest", "verify", "headroom", "healthy", "backup", "switch",
                     "notifier", "command", "image_id", "running"):
            setattr(self, name, patch.object(d, name).start())
        self.image_id.side_effect = lambda ref: ref
        self.verify.return_value = self.target
        self.latest.return_value = ("tag", RAW)

    def ready(self):
        self.state.update(candidate="tag", since=0)

    def test_coalesce_and_unchanged(self):
        d.poll(self.state, False)
        self.latest.return_value = ("other", RAW)
        d.poll(self.state, False)
        self.verify.assert_not_called()
        self.state["since"] = 0
        self.latest.side_effect = [("other", RAW), ("other", None), ("other", None)]
        d.poll(self.state, False)
        d.poll(self.state, False)
        self.switch.assert_called_once_with(self.target, ["frontend"])
        self.assertEqual(self.state["history"][0]["commit"], OLD)
        self.backup.assert_called_once()

    def test_hold_before_mutation(self):
        self.ready()
        self.state["baseline"] = "different"
        with self.assertRaises(d.Hold):
            d.poll(self.state, False)
        self.command.assert_not_called()
        self.state["baseline"] = BASE
        for method in (self.latest, self.headroom, self.backup):
            method.side_effect = d.Hold("unavailable")
            with self.assertRaises(d.Hold):
                d.poll(self.state, False)
            method.side_effect = None
        self.switch.assert_not_called()

    def test_low_disk_after_pull_or_backup_keeps_old_services(self):
        self.ready()
        for checks in ([None, d.Hold("low disk")], [None, None, d.Hold("low disk")]):
            self.headroom.reset_mock()
            self.headroom.side_effect = checks
            with self.assertRaisesRegex(d.Hold, "low disk"):
                d.poll(self.state, False)
            self.assertEqual(self.headroom.call_args_list[0].args, (123,))
            self.assertEqual(self.headroom.call_args_list[-1].args, ())
            self.switch.assert_not_called()
        self.backup.assert_called_once()

    def test_failure_and_recovery(self):
        self.ready()
        self.latest.side_effect = [("tag", RAW), ("tag", None)]
        self.switch.side_effect = [d.Hold("stale worker"), None]
        with self.assertRaises(d.Hold):
            d.poll(self.state, False)
        self.assertEqual(self.switch.call_args.args[0]["commit"], OLD)
        self.assertTrue(self.state["paused"])
        self.assertEqual(self.state["failed"], SHA)
        d.control(self.state, "tick", [])
        self.assertEqual(self.switch.call_count, 2)

    def test_interrupted(self):
        d.write(d.STATE / "switching", dict(id="1", commit=SHA, services=["frontend"]))
        d.control(self.state, "tick", [])
        self.switch.assert_called_once_with(self.state["live"], ["frontend"])
        self.assertTrue(self.state["paused"])
        self.latest.assert_not_called()

    def test_recovery_after_committed_switch(self):
        self.state["completed"] = "done"
        d.write(d.STATE / "switching", dict(id="done", commit=SHA, services=["frontend"]))
        d.control(self.state, "tick", [])
        self.switch.assert_not_called()
        self.assertFalse((d.STATE / "switching").exists())

    def test_no_restart_while_waiting_for_external_recovery(self):
        self.running.return_value = self.state["live"]["ids"]
        self.healthy.side_effect = d.Hold("site unavailable")
        d.write(d.STATE / "switching", dict(id="1", commit=SHA, services=["frontend"]))
        with self.assertRaises(d.Hold):
            d.recover(self.state)
        self.switch.assert_not_called()
        self.assertTrue((d.STATE / "switching").exists())
        self.assertTrue((d.STATE / "alert").exists())

    def test_shared_refs_and_pins(self):
        refs = ["solara-local:" + str(n)*64 for n in range(5)]
        images = [cleanup.Image(i, None, (ref,), pinned=i == 3) for i, ref in enumerate(refs)]
        state = dict(managed=refs, live=dict(refs={"a": refs[0]}, ids={"a": 0}),
                     history=[dict(refs={"a": refs[1]}, ids={"a": 1})])
        self.assertEqual(list(cleanup.release_plan(state, images, dict(zip(refs, range(5))), {2})),
                         [(refs[4], images[4])])


class Registry(unittest.TestCase):
    def test_scratch_image_and_etag(self):
        import io
        import tarfile
        import hashlib
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
            entry = tarfile.TarInfo("release.json")
            entry.size = len(RAW)
            archive.addfile(entry, io.BytesIO(RAW))
        blob = buffer.getvalue()
        digest = "sha256:" + hashlib.sha256(blob).hexdigest()
        manifest = json.dumps(dict(layers=[dict(digest=digest)])).encode()
        auth = (b'{"token":"test"}', {})
        with patch.object(v, "read", side_effect=[auth, (manifest, {"ETag": "abc"}),
                                                  (blob, {}), auth, (None, {})]) as read:
            self.assertEqual(v.latest(), ("abc", RAW))
            self.assertEqual(v.latest("abc"), ("abc", None))
            self.assertEqual(read.call_args.args[0].get_header("If-none-match"), "abc")

    def test_rate_limit(self):
        from urllib.error import HTTPError
        with patch.object(v, "urlopen", side_effect=HTTPError(
                "", 429, "", {"Retry-After": "3700"}, None)), self.assertRaises(d.Hold) as error:
            v.latest()
        self.assertEqual(error.exception.delay, 3700)

    def test_subject_binding(self):
        subject = dict(name="other", digest=dict(sha256=SHA))
        result = json.dumps([dict(verificationResult=dict(statement=dict(subject=[subject])))])
        with patch.object(v, "command", return_value=result) as command, self.assertRaises(d.Hold):
            v.attest("release.json", SHA, "release.json", SHA)
        self.assertIn("--deny-self-hosted-runners", command.call_args.args)
        self.assertIn("--source-digest", command.call_args.args)


class Notifier(unittest.TestCase):
    def test_baseline_and_silent_rollback(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(d, "DISCORD", Path(tmp)), \
                patch.object(d, "command", return_value="proxy"):
            (d.DISCORD / "lock").touch()
            path = d.DISCORD / "deploy.json"
            initial = dict.fromkeys(d.SERVICES, OLD)
            updated = dict(initial, frontend=SHA)
            d.write(path, {"live": dict(initial, nginx="proxy")})
            d.notifier(initial)
            with self.assertRaises(d.Hold):
                d.notifier(updated)
            d.notifier(updated, reset=True)
            self.assertEqual(json.loads(path.read_text()), {"live": dict(updated, nginx="proxy")})
