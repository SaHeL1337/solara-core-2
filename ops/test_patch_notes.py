import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from test_deploy import BASE, OLD, d
from test_release_status import HEAD, RUN
import patch_notes as notes


class Notes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(patch.stopall)
        root = Path(tmp.name)
        patch.multiple(d, STATE=root, DISCORD=root).start()
        patch.multiple(notes, STATE=root, DISCORD=root).start()
        (root / "report").mkdir()
        for name in ("headroom", "healthy", "backup", "switch", "notifier", "running"):
            setattr(self, name, patch.object(d, name).start())
        patch.object(d, "latest", return_value=("tag", None)).start()
        ids = dict.fromkeys(d.SERVICES, OLD)
        self.previous = ids
        live = dict(commit=OLD, build=31, manual=BASE, ids=ids, refs=ids, deployedAt=100)
        self.state = dict(live=live, floor=OLD, history=[], candidate="tag", since=0,
                          releases=[dict(build=31, deployedAt=100, summary="First update.")],
                          managed=[], paused=False, baseline=BASE)
        ids = dict(ids, backend=HEAD, worker=HEAD, bots=HEAD)
        self.target = dict(commit=HEAD, build=33, run=RUN, attempt=1, manual=BASE, ids=ids, refs=ids)
        d.save(self.state)

    def releases(self):
        return json.loads((d.STATE / "report/deployment.json").read_text())["releases"]

    def test_grouped_backend_release_and_delayed_delivery(self):
        images = self.target["ids"]
        notes.stage("Grouped changes for fleets and trading.", HEAD)
        self.assertIsNone(notes.announcement(images, self.previous))
        self.switch.side_effect = lambda *_: self.assertIsNone(notes.announcement(images, self.previous))
        d.rollout(self.state, self.target)
        notes.stage("Different draft for the next update.")
        self.assertEqual([r["build"] for r in self.releases()], [33, 31])
        self.assertIsNone(notes.announcement(self.previous, self.previous))
        send = Mock()
        previous = self.previous
        for observation in range(4):
            # The existing host notifier owns two-sample health and the durable live baseline.
            if observation < 1:
                continue
            with patch.object(notes.time, "time", return_value=9999999999):
                message = notes.announcement(images, previous)
            if message:
                send(**message)
                previous = images
        send.assert_called_once_with(heading="Solara Core · Alpha #33",
                                     summary="Grouped changes for fleets and trading.")
        self.assertEqual(self.releases()[0]["summary"], send.call_args.kwargs["summary"])
        d.rollout(self.state, dict(self.target, build=34))
        self.assertIsNone(notes.announcement(images, previous))
        d.control(self.state, "rollback", [])
        self.assertIsNone(notes.announcement(self.previous, images))
        self.assertEqual(self.state["live"]["build"], 31)
        self.assertEqual([r["build"] for r in self.releases()], [33, 31])

    def test_failed_release_does_not_leak_its_note(self):
        notes.stage("Failed candidate.")
        self.switch.side_effect = [d.Hold("unhealthy"), None]
        with self.assertRaises(d.Hold):
            d.rollout(self.state, self.target)
        self.assertEqual(len(self.releases()), 1)
        self.assertIsNone(notes.announcement(self.target["ids"], self.previous))
        self.switch.side_effect = None
        d.rollout(self.state, dict(self.target, commit="c" * 40, build=35))
        self.assertEqual(self.releases()[0]["summary"], notes.GENERIC)
        self.assertEqual(notes.announcement(self.target["ids"], self.previous)["summary"], notes.GENERIC)

    def test_prior_verified_build_uses_generic_copy(self):
        del self.state["releases"]
        d.rollout(self.state, self.target)
        self.assertEqual(self.releases()[1], dict(build=31, deployedAt=100, summary=notes.GENERIC))

    def test_invalid_expired_and_unrelated_drafts(self):
        with self.assertRaises(ValueError):
            notes.stage("@everyone")
        with patch.object(notes.time, "time", return_value=0):
            notes.stage("Expired")
        for commit in (None, OLD):
            if commit:
                notes.stage("Wrong release", commit)
            job = dict(commit=HEAD)
            notes.bind(d.DISCORD, self.state, job)
            self.assertNotIn("summary", job)
