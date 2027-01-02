import json
from datetime import datetime, timezone
import unittest
from unittest.mock import patch
from types import SimpleNamespace
import monitor


class MonitorTests(unittest.TestCase):
    def test_sustained_load_and_recovery(self):
        alerts = set()
        previous = {"time": 0, "total": 0, "idle": 0}
        disk = SimpleNamespace(f_blocks=42, f_bfree=22, f_bavail=20,
                               f_frsize=2**30, f_files=100, f_favail=80)
        for i in range(1, 12):
            idle = min(i, 10) * 50 + (100 if i == 11 else 0)
            sample = f"cpu  {100*i-idle} 0 0 {idle} 0 0 0 0"
            current = {"time": 60*i}
            alerts.clear()
            with patch.object(monitor.Path, "read_text", side_effect=[
                sample, "MemTotal: 1000 kB\nMemAvailable: 400 kB"
            ]), patch.object(monitor.os, "statvfs", return_value=disk):
                monitor.resources(previous, current, alerts)
            self.assertEqual(bool(alerts), i == 10)
            previous = current

    def test_disk_reserve_and_inodes(self):
        for free, severity in [(11, ""), (8, "Disk space warning"), (4, "Disk space warning"),
                               (2, "Critical disk")]:
            stats = SimpleNamespace(f_blocks=42, f_bfree=free+2, f_bavail=free,
                                    f_frsize=2**30, f_files=100, f_favail=20)
            alerts = set()
            monitor.disk_pressure(stats, alerts)
            self.assertEqual(len(alerts), int(bool(severity)))
            if severity:
                self.assertIn(severity, alerts.pop())
        stats.f_favail = 9
        monitor.disk_pressure(stats, alerts)
        self.assertTrue(any("inodes" in a for a in alerts))

    def test_service_restart_stalled_tick_and_gateway(self):
        rows = [f"/solara-core-{s}-1 id running start 0 none" for s in monitor.SERVICES if s != "pgadmin"]
        rows = "\n".join(rows).replace("worker-1 id running start 0 none", "worker-1 id running start 0 unhealthy")
        alerts = set()
        with patch.object(monitor, "run", side_effect=["id", rows, ' "GET / HTTP/1.1" 502 5']):
            current = {"time": 1}
            monitor.containers({"backend": {"id": "id", "started": "earlier"}}, current, alerts)
        self.assertEqual(current["checks"]["worker"], "unhealthy")
        self.assertEqual(current["checks"]["db"], "unavailable")
        self.assertIn("worker stopped or unhealthy", alerts)
        self.assertIn("pgadmin missing", alerts)
        self.assertIn("backend restarted within 24 hours", alerts)
        self.assertIn("Gateway returned 502 in the last two minutes", alerts)

    def test_website_fallback_is_not_health(self):
        alerts = set()
        with patch.object(monitor, "run", return_value='<div id="root"></div>'):
            checks = {"frontend": "healthy", "backend": "healthy"}
            monitor.web(alerts, checks)
            self.assertEqual(checks, {"frontend": "healthy", "backend": "unhealthy"})
        self.assertEqual(alerts, {"Unexpected HTTPS response for /api/health"})


class GameTests(unittest.TestCase):
    now = 1_800_000_000

    def snapshot(self, **fields):
        return dict(dict(at=self.now, botsEnabled=True, repeated=[], backlog={},
                         lastSuccess=dict.fromkeys(monitor.JOBS, self.now)), **fields)

    def check(self, sample, previous=None, tick=None, db="healthy", spike=False):
        current = dict(time=self.now, checks=dict(db=db), apiSpike=spike)
        alerts = set()
        with patch.object(monitor, "run", side_effect=[json.dumps(sample), str(tick or self.now)]) as run:
            monitor.game_health(previous or {}, current, alerts)
            if sample and sample.get("botsEnabled") is False:
                self.assertEqual(run.call_count, 1)
        self.assertNotIn("private", json.dumps([current, sorted(alerts)]))
        return current

    def test_idle_healthy_disabled_or_stopped_bots(self):
        for enabled in (True, False):
            state = self.check(self.snapshot(botsEnabled=enabled, log="private"))
            self.assertEqual(state["game"]["incidents"], {})
            self.assertEqual(state["game"]["overdue"]["returns"]["count"], 0)
            self.assertEqual("bots" in state["game"]["lastSuccess"], enabled)
        late = self.check(self.snapshot(), tick=self.now - 200)
        self.assertEqual(late["game"]["incidents"], {"bots": "warning"})

    def test_repeated_failures_and_late_work_despite_fresh_heartbeat(self):
        sample = self.snapshot(repeated=["settlement", "production", "private"], backlog={
            "arrivals": dict(count=1, oldestSeconds=610, user="private"),
            "ships": dict(count=20, oldestSeconds=60),
            "returns": dict(count=10, oldestSeconds=300),
        })
        sample["lastSuccess"]["research"] -= 181
        state = self.check(sample)
        self.assertEqual(state["game"]["incidents"], dict(arrivals="warning", ships="warning",
                         returns="critical", research="critical", production="warning", settlement="warning"))
        self.assertEqual(state["game"]["overdue"]["arrivals"], dict(count=1, oldestSeconds=610))
        self.now += 30
        lost = self.check(None, state)
        self.assertEqual(lost["game"]["incidents"], state["game"]["incidents"])
        failed = self.check(self.snapshot(backlog=None), lost)
        self.assertEqual(failed["game"]["incidents"]["returns"], "critical")
        self.assertEqual(failed["game"]["overdue"], {})
        self.assertEqual(self.check(self.snapshot(), failed)["game"]["incidents"], {})

    def test_short_restart_and_stale_or_invalid_evidence(self):
        sample = self.snapshot()
        state = self.check(sample)
        self.now += 65
        short = self.check(sample, state, db="unavailable")
        self.assertEqual(short["game"]["incidents"], {})
        self.now += 120
        down = self.check(None, short, db="unhealthy")
        for name in ("database", "worker", "research", "sampling"):
            self.assertEqual(down["game"]["incidents"][name], "critical")
        invalid = self.check(self.snapshot(backlog={"arrivals": {"count": "private"}}), down)
        self.assertEqual(invalid["game"]["incidents"]["sampling"], "critical")
        self.assertEqual(self.check(self.snapshot(), invalid)["game"]["incidents"], {})

    def test_error_burst_requires_two_windows_and_ignores_readiness(self):
        def log(age, path, status=503):
            at = datetime.fromtimestamp(self.now - age, timezone.utc).isoformat()
            return (f'{at} ip - - [date] "GET /api/{path} HTTP/1.1" {status} 20 "-" "-"\n') * 5

        burst = log(20, "users")
        for path in ("ready", "ready?probe", "health", "ready/"):
            self.assertFalse(monitor.api_spike(burst + log(90, path), self.now))
        self.assertFalse(monitor.api_spike(burst + log(91, "users", 404), self.now))
        self.assertTrue(monitor.api_spike(burst + log(61, "map", 500), self.now))
        state = self.check(self.snapshot(), spike=True)
        self.assertEqual(state["game"]["incidents"], {"api_errors": "warning"})
        self.assertEqual(self.check(self.snapshot(), state)["game"]["incidents"], {})


if __name__ == "__main__":
    unittest.main()
