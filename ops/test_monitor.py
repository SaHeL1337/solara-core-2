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


if __name__ == "__main__":
    unittest.main()
