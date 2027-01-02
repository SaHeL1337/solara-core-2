import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

from test_deploy import BASE, OLD, SHA, RELEASE, d, v
import bootstrap as b

BEFORE = "model Planet {\n id String @id\n}"
AFTER = BEFORE.replace("}", " ore Int?\n}")


def setup_controller(root, schema=BEFORE):
    patch.object(b, "ROOT", root).start()
    repo = RELEASE.parents[1]
    for path in ("ops/bootstrap.py", "ops/verify_release.py", ".github/release/release.py"):
        shutil.copy(repo / path, root)
    files = {path: (repo / path).read_text() for path in v.BUNDLE}
    files[b.SCHEMA] = schema
    b.seed(files, schema)
    return files


class Schema(unittest.TestCase):
    def test_only_optional_fields_across_skipped_releases(self):
        actual = (RELEASE.parents[1] / b.SCHEMA).read_text()
        updated = actual.replace("model User {", "model User {\n  badge String?").replace(
            "model Planet {", "model Planet {\n  collectedAt DateTime?\n  ore Int?")
        self.assertEqual(b.additions(actual, updated), [
            ("User", "badge", "text"), ("Planet", "collectedAt", "timestamp(3) without time zone"),
            ("Planet", "ore", "integer")])
        self.assertEqual(b.additions(actual, "// test\n" + actual), [])

    def test_manual_changes(self):
        for new in ("", BEFORE.replace("id", "uid"), BEFORE.replace("String", "Int"),
                    BEFORE + "\nmodel Other {\n}", AFTER.replace("Int?", "Int"),
                    AFTER.replace("Int?", "Int? @unique"), AFTER.replace("Int?", "User?"),
                    AFTER.replace("ore", 'ore";DROP TABLE'), AFTER.replace("ore", "a" * 64),
                    AFTER.replace("ore", "@@map(\"other\")\n ore"), AFTER.replace("ore", "/* ore")):
            with self.subTest(new=new), self.assertRaisesRegex(v.Hold, "manual schema"):
                b.additions(BEFORE, new)
        with self.assertRaises(v.Hold):
            b.additions(AFTER, BEFORE)


class Updates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(patch.stopall)
        self.root = Path(temp.name)
        self.files = setup_controller(self.root)
        self.initial = (self.root / "current").resolve()
        self.files["ops/patch_notes.py"] += "\n# updated"
        ids = dict.fromkeys(d.SERVICES, OLD)
        self.state = dict(live=dict(commit=OLD, ids=ids, refs=ids, manual=BASE), managed=[],
                          history=[], floor=OLD, paused=False, candidate="tag", since=0,
                          baseline=BASE, announcement="last", completed="last")
        self.target = dict(commit=SHA, refs=ids.copy(), manual=BASE, layer_bytes=1)
        patch.multiple(d, STATE=self.root, DISCORD=self.root).start()
        for name in ("headroom", "healthy", "backup", "switch", "notifier", "command", "compose"):
            setattr(self, name, patch.object(d, name).start())
        patch.object(d, "image_id", side_effect=lambda ref: ref).start()
        patch.object(d, "verify", side_effect=lambda *_: dict(self.target, bundle=self.files)).start()
        self.latest = patch.object(d, "latest", side_effect=lambda tag: ("tag", None if tag else b"raw")).start()

    def test_seed_uses_applied_schema_and_stable_entrypoints(self):
        b.seed({**self.files, b.SCHEMA: AFTER}, BEFORE)
        self.assertEqual((self.root / "current/schema.prisma").read_text(), BEFORE)
        self.assertEqual((self.root / "patch_notes.py").read_text(), self.files["ops/patch_notes.py"])
        self.assertFalse((self.root / "bootstrap.py").is_symlink())
        self.assertIn("dry-run", v.command(sys.executable, "-B", str(self.root / "deploy.py"), "--help"))

    def test_cleanup_keeps_current_previous_and_unrelated_paths(self):
        other = self.root / "build-backup"
        other.mkdir()
        for _ in range(4):
            previous = (self.root / "current").resolve()
            b.activate(b.stage(self.files))
            self.assertEqual((self.root / "previous").resolve(), previous)
            self.assertTrue(previous.is_dir())
        self.assertTrue(other.is_dir())
        self.assertLessEqual(len(list(self.root.glob("build-*/.controller"))), 3)

    def test_only_host(self):
        d.poll(self.state, False)
        self.assertEqual(self.initial, (self.root / "previous").resolve())
        self.assertIsNone(b.plan(self.files))
        self.assertEqual(self.state["floor"], SHA)
        self.assertEqual(self.state["live"]["commit"], OLD)
        self.assertEqual(self.state["completed"], "last")
        self.assertEqual(self.state["announcement"], "last")
        self.assertNotIn("bundle", (self.root / "state.json").read_text())
        self.switch.assert_not_called()
        self.notifier.assert_not_called()
        self.backup.assert_not_called()
        self.compose.assert_not_called()

    def test_invalid_module_or_path_keeps_current(self):
        with self.assertRaises(v.Hold):
            b.stage(dict(self.files, **{"../x.py": "bad"}))
        self.files["ops/deploy.py"] = "broken("
        with self.assertRaises(v.Hold):
            d.poll(self.state, False)
        self.assertEqual(self.initial, (self.root / "current").resolve())
        self.command.assert_not_called()

    def test_dry_run_and_manual_holds(self):
        d.poll(self.state, True)
        self.assertEqual(list(self.root.glob("build-*")), [self.initial])
        self.files[b.SCHEMA] = ""
        with self.assertRaisesRegex(v.Hold, "manual schema"):
            d.poll(self.state, False)
        self.assertEqual(self.state["pending"]["status"], "manual")
        self.state["baseline"] = "different"
        with self.assertRaisesRegex(v.Hold, "manual review"):
            d.poll(self.state, False)
        self.command.assert_not_called()
        self.compose.assert_not_called()
        self.assertEqual(list(self.root.glob("build-*")), [self.initial])

    def test_failed_or_superseded_release(self):
        self.target["refs"]["frontend"] = SHA
        self.files[b.SCHEMA] = AFTER
        self.latest.side_effect = [("tag", b"raw"), ("next", b"other")]
        with self.assertRaisesRegex(v.Hold, "superseded"):
            d.poll(self.state, False)
        self.compose.assert_not_called()
        self.latest.side_effect = [("tag", b"raw"), ("tag", None)]
        self.switch.side_effect = [v.Hold("unhealthy"), None]
        with self.assertRaisesRegex(v.Hold, "unhealthy"):
            d.poll(self.state, False)
        self.assertEqual(self.initial, (self.root / "current").resolve())
        self.assertEqual(self.state["failed"], SHA)
        self.assertEqual(self.state["live"]["commit"], OLD)

    def test_interrupted_activation(self):
        for changed in (False, True):
            with self.subTest(changed=changed):
                self.files["ops/monitor.py"] += "\n# changed"
                self.state.update(floor=OLD, candidate="tag", since=0, etag=None)
                if changed:
                    self.target["refs"]["frontend"] = SHA
                with patch.object(b, "activate", side_effect=OSError), self.assertRaises(OSError):
                    d.poll(self.state, False)
                state = json.loads((self.root / "state.json").read_text())
                d.recover(state)
                self.assertIsNone(b.plan(self.files))
                self.assertFalse((self.root / "switching").exists())
                previous = (self.root / "previous").resolve()
                b.activate(state["controller"])
                self.assertEqual(previous, (self.root / "previous").resolve())
