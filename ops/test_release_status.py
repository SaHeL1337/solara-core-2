import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_deploy import BASE, OLD, RAW, d, v
import release_status as report

HEAD = "ebf1282ad925eee4fd1948b6709e8a5d502bd2c4"
RUN = 53221530664


class Status(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(patch.stopall)
        self.root = Path(tmp.name)
        patch.object(d, "STATE", self.root).start()
        patch.object(d, "DISCORD", self.root).start()
        patch.object(report, "STATE", self.root).start()
        patch.object(report, "MONITOR", self.root / "monitor").start()
        (self.root / "report").mkdir()
        for name in ("headroom", "healthy", "backup", "switch", "notifier", "command", "running"):
            setattr(self, name, patch.object(d, name).start())
        self.latest = patch.object(d, "latest", return_value=("tag", None)).start()
        old = dict.fromkeys(d.SERVICES, OLD)
        live = dict(commit=OLD, build=31, manual=BASE, ids=old, refs=old)
        self.state = dict(live=live, floor=OLD, history=[], candidate="tag", since=0,
                          managed=[], paused=False, baseline=BASE)
        ids = dict(old, backend=HEAD, worker=HEAD, bots=HEAD)
        self.target = dict(commit=HEAD, build=33, run=RUN, attempt=1, manual=BASE,
                           layer_bytes=1, ids=ids, refs=ids)

    def test_game_observations_survive_missing_github_metadata(self):
        directory = self.root / "report"
        (directory / "deployment.json").write_text(json.dumps({"events": []}))
        game = dict(at=120, incidents={"worker": "critical"})
        report.MONITOR.write_text(json.dumps(dict(time=120, checks={}, game=game, alert="private")))
        with patch.object(report, "command", side_effect=TimeoutError):
            report.enrich()
        path = directory / "health.json"
        self.assertEqual(json.loads(path.read_text()), dict(at=120, checks={}, game=game))
        game.update(at=180, incidents={})
        report.MONITOR.write_text(json.dumps(dict(time=180, checks={}, game=game)))
        with patch.object(report.time, "time", return_value=path.stat().st_mtime + 31), \
                patch.object(report, "command", return_value="{}"):
            report.api("compare")
        self.assertEqual(json.loads(path.read_text())["game"], game)

    def test_backend_only_and_retry(self):
        self.latest.return_value = ("tag", RAW)
        self.state["baseline"] = "held"
        with patch.object(d, "verify", return_value=self.target), self.assertRaises(d.Hold):
            d.poll(self.state, False)
        self.assertEqual(self.state["pending"]["status"], "manual")
        self.assertEqual(self.state["live"]["build"], 31)
        self.state["baseline"] = BASE
        self.latest.return_value = ("tag", None)
        d.rollout(self.state, self.target)
        self.assertEqual(self.switch.call_args.args[1], ["backend", "bots", "worker"])
        self.assertEqual(self.state["live"]["build"], 33)
        d.rollout(self.state, dict(self.target, build=34, commit="c" * 40))
        self.assertEqual(self.state["live"]["build"], 33)
        self.assertEqual(len(self.state["events"]), 1)
        self.assertNotIn("ids", json.dumps(report.snapshot(self.state)))
        d.control(self.state, "rollback", [])
        self.assertEqual(self.state["live"]["build"], 31)
        self.assertEqual(self.state["events"][0]["status"], "rolled_back")
        self.state["history"].clear()
        self.assertEqual(self.state["events"][1]["build"], 33)

    def test_failed_switch_recovery_is_idempotent(self):
        self.switch.side_effect = [d.Hold("failed"), d.Hold("offline"), None]
        with self.assertRaises(d.Hold):
            d.rollout(self.state, self.target)
        self.assertEqual(self.state["live"]["build"], 31)
        job = (self.root / "switching").read_text()
        d.recover(self.state)
        (self.root / "switching").write_text(job)
        d.recover(json.loads((self.root / "state.json").read_text()))
        self.assertEqual([e["status"] for e in self.state["events"]], ["restored", "failed"])

    def test_complete_comparison_and_cache(self):
        d.rollout(self.state, self.target)
        first = "b" * 40
        base = dict(repo=dict(full_name=v.REPO), ref="main")
        pr = dict(base=base, merged_at="today", number=42, body="Also see #123")
        result = [dict(commits=[dict(sha=sha)], total_commits=2) for sha in (first, HEAD)]
        result.extend([[dict(pr, number=40)], [pr, dict(pr, number=43)]])
        with patch.object(report, "api", side_effect=result) as api, \
                patch.object(report, "workflow", side_effect=v.Hold("unavailable")), \
                patch.object(report, "linked_issues", side_effect=[[], [41], [3, 5]]):
            report.enrich()
            report.enrich()
            self.assertEqual(api.call_count, 4)
        links = json.loads((self.root / "report/changes.json").read_text())[OLD + "..." + HEAD]
        self.assertEqual(links["commits"], [first, HEAD])
        self.assertEqual(links["pulls"], [dict(number=40, issues=[]), dict(number=42, issues=[41]),
                                          dict(number=43, issues=[3, 5])])

    def test_failed_phase_is_allowlisted_and_optional(self):
        run = dict(head_sha=HEAD, id=RUN, run_attempt=1, run_number=33, status="completed",
                   conclusion="failure")
        for job, phase in (("publish", "publish"), ("playtest", "playtest"), ("unknown", "workflow")):
            jobs = [dict(name=job, conclusion="failure")]
            with patch.object(report, "api", side_effect=[dict(workflow_runs=[run]), dict(jobs=jobs)]):
                self.assertEqual(report.workflow()["phase"], phase)
        with patch.object(report, "api", side_effect=[dict(workflow_runs=[run]), d.Hold("offline")]):
            self.assertEqual(report.workflow()["phase"], "workflow")

    def test_workflow_progress_never_implies_rollout(self):
        run = dict(head_sha=HEAD, id=RUN, run_attempt=1, run_number=33, status="in_progress")
        for job, expected in (("playtest", "testing"), ("publish", "building")):
            with patch.object(report, "api", side_effect=[dict(workflow_runs=[run]),
                              dict(jobs=[dict(name=job, status="in_progress")])]):
                self.assertEqual(report.workflow()["status"], expected)
        for conclusion in ("skipped", "success", "cancelled"):
            run.update(status="completed", conclusion=conclusion)
            with patch.object(report, "api", return_value=dict(workflow_runs=[run])):
                self.assertIsNone(report.workflow())
