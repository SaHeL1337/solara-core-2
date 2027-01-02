"""Private operator alerts use disposable files, a fake clock and no network."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import alerts as a


class Incidents(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(patch.stopall)
        self.root = Path(temp.name)
        patch.object(a, "BASE", self.root).start()
        self.now = 1800000000
        self.sample = {"checks": dict.fromkeys(a.SERVICES, "healthy"), "alerts": []}
        self.deploy = dict(live=dict(build=21, commit="old", run=321), completed="first")
        self.next = dict(build=22, commit="new", run=322)
        self.workflow = {}
        self.posts = []
        self.sender = lambda body, nonce: self.posts.append((body, nonce))
        self.tick(0)

    def tick(self, dt=60, modified=None, switching=False, maintenance=False, info=True,
             stale_monitor=False, stale_workflow=False):
        self.now += dt
        if not stale_monitor:
            self.sample["time"] = self.now
        if not stale_workflow:
            self.workflow["at"] = self.now
        # Every invocation loses its process memory, just like the timer.
        state = a.read(self.root / "state.json")
        updates, context = a.observe(state, self.sample, self.deploy, self.workflow,
                                     modified or self.now, switching, self.now, maintenance, info)
        a.deliver(state, updates, context, self.now, self.sender)

    def publish(self):
        self.deploy.update(live=dict(self.next, deployedAt=self.now), completed="second",
                           events=[dict(self.next, status="live")])

    def test_only_confirmed_rollout_and_mute(self):
        self.deploy["pending"] = dict(self.next, status="awaiting")
        self.tick()
        self.assertFalse(self.posts)
        del self.deploy["pending"]
        self.publish()
        self.tick(switching=True)
        self.assertFalse(self.posts)
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertIn("Info", self.posts[0][0])
        self.assertIn("#22", self.posts[0][0])
        self.assertIn(a.RUN + "322", self.posts[0][0])
        self.deploy["completed"] = "third"
        self.tick(info=False)
        self.tick()
        self.assertEqual(len(self.posts), 1)

    def test_workflow_and_controller_failures(self):
        self.workflow["candidate"] = dict(self.next, status="failed", phase="publish")
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertIn("publication failed", self.posts[0][0])
        self.assertIn("Live [#21]", self.posts[0][0])
        self.assertIn("#22", self.posts[0][0])
        self.workflow["candidate"] = dict(build=23, run=323, commit="newer", status="testing")
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.workflow["candidate"].update(status="failed", phase="playtest")
        self.tick()
        self.assertIn("playtest failed", self.posts[1][0])
        self.workflow["candidate"] = None
        self.tick()
        self.assertIn("Resolved · Main build", self.posts[2][0])
        self.deploy.update(failures=1, pending=dict(self.next, status="awaiting"))
        self.tick()
        self.assertIn("deployment failed", self.posts[3][0])

    def test_stalled_release_idle_supersession_and_maintenance(self):
        self.tick(9000)
        self.deploy.update(pending=dict(self.next, status="awaiting"), candidate="one", since=self.now)
        self.tick(90)
        self.tick(809)
        self.deploy.update(candidate="two", pending={"status": "awaiting"}, since=self.now)
        self.tick(1)
        self.tick(899)
        self.assertFalse(self.posts)
        self.tick(1)
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertIn("stalled for 15 minutes", self.posts[0][0])
        self.deploy["pending"] = dict(self.next, status="manual")
        self.tick()
        self.assertIn("manual review", self.posts[1][0])
        self.deploy.update(paused=True, pending=None)
        self.tick(1200, maintenance=True, modified=1, stale_workflow=True)
        self.assertEqual(len(self.posts), 2)
        self.tick()
        self.assertIn("Paused", self.posts[2][0])
        self.deploy.update(paused=False)
        self.tick()
        self.assertIn("Resolved · Deployment", self.posts[3][0])

    def test_rollback_requires_confirmed_restoration(self):
        failure = dict(self.next, status="failed")
        self.deploy.update(paused=True, pending=failure, events=[failure])
        self.tick(switching=True)
        self.tick(switching=True)
        self.assertEqual(len(self.posts), 1)
        self.assertIn("Recovery unconfirmed", self.posts[0][0])
        self.deploy["events"].insert(0, dict(self.deploy["live"], status="restored"))
        self.deploy["completed"] = "restored"
        self.tick(switching=True)
        self.assertEqual(len(self.posts), 1)
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 2)
        self.assertIn("Rollback verified", self.posts[1][0])
        self.assertIn("Paused", self.posts[1][0])
        self.deploy.update(pending=None, completed="manual-rollback",
                           events=[dict(self.deploy["live"], status="rolled_back")])
        self.tick()
        self.assertIn("Operator rollback", self.posts[2][0])
        self.assertFalse(any("Info" in body for body, _ in self.posts))

    def test_deduplicate_escalation_and_recovery(self):
        self.sample["alerts"] = ["Disk space warning (80% used or at most 6 GiB free)"]
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertIn("Warning · Disk space", self.posts[0][0])
        self.sample["alerts"].append("Critical disk pressure (95% used or at most 2 GiB free)")
        self.tick()
        self.sample["alerts"].pop()
        self.tick()
        self.assertIn("Critical · Disk space", self.posts[1][0])
        self.sample["alerts"].clear()
        self.tick()
        self.tick()
        self.assertIn("Resolved · Disk space · 4m", self.posts[2][0])
        self.assertEqual(len(self.posts), 3)

    def test_overdue_maintenance_and_stale_snapshots(self):
        self.sample["alerts"] = ["No verified backup within 26 hours", "maintenance check failed (Error)",
                                 "Less than 15% of filesystem inodes available",
                                 "CPU above 35% for 10 minutes", "Available memory below 10% for 5 minutes"]
        self.tick()
        for signal in ("Backups", "Maintenance", "Inodes", "CPU", "Memory"):
            self.assertIn(signal, self.posts[0][0])
        self.tick(600, modified=1, stale_monitor=True, stale_workflow=True)
        self.assertEqual(len(self.posts), 2)
        for signal in ("Health monitor", "Deployment monitor", "Release observer"):
            self.assertIn(signal, self.posts[1][0])
        self.assertNotIn("Resolved", self.posts[1][0])

    def test_transient_and_superseded_work(self):
        self.sample["checks"]["backend"] = "unhealthy"
        self.tick()
        self.sample["checks"]["backend"] = "healthy"
        self.tick()
        self.deploy.update(failures=1, reason="release superseded during preparation",
                           pending=dict(self.next, status="awaiting"), since=self.now - 1200)
        self.tick()
        self.deploy.update(failures=0, reason=None, pending=None)
        self.tick()
        self.assertFalse(self.posts)

    def test_service_interruption_and_restarts(self):
        for name in ("backend", "db", "frontend", "worker", "bots"):
            self.sample["checks"][name] = "unhealthy"
        self.tick(switching=True)
        self.tick(switching=True)
        self.assertFalse(self.posts)
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 1)
        for label in ("API", "Database", "Website", "Game worker", "Bot worker"):
            self.assertIn(label, self.posts[0][0])
        self.sample["checks"] = dict.fromkeys(a.SERVICES, "healthy")
        self.sample["worker"] = dict(id="same", until=self.now + 86400, count=1)
        self.tick()
        self.assertNotIn("restarts", self.posts[1][0])
        self.sample["worker"]["until"] += 60
        self.tick()
        self.assertIn("Repeated restarts", self.posts[2][0])

    def test_container_starting_and_default_proxy_have_no_false_recovery(self):
        self.sample["checks"]["nginx"] = "unavailable"
        self.sample["checks"]["bots"] = "unhealthy"
        self.sample["game"] = dict(at=self.now, botsEnabled=False, incidents={})
        self.sample["checks"]["worker"] = "unhealthy"
        self.tick()
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertNotIn("Bot worker", self.posts[0][0])
        self.assertNotIn("Gateway", self.posts[0][0])
        self.sample["checks"]["worker"] = "unavailable"
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.sample["checks"]["worker"] = "healthy"
        self.sample["game"]["at"] = self.now
        self.tick()
        self.assertIn("Resolved · Game worker", self.posts[1][0])
        self.sample["worker"] = dict(id="container", until=self.now + 86400, count="2")
        self.tick()
        self.assertIn("Repeated restarts", self.posts[2][0])

    def test_stalled_release_on_startup_uses_controller_timestamp(self):
        self.deploy.update(pending=dict(self.next, status="awaiting"), since=self.now - 901.25)
        self.tick()
        self.assertIn("stalled for 15 minutes", self.posts[0][0])

    def test_private_timer_never_writes_to_other_services(self):
        deploy = self.root / "deploy"
        (deploy / "report").mkdir(parents=True)
        monitor = self.root / "monitor"
        notice = self.root / "notice"
        notice.write_text("SSH warning")
        self.sample["alerts"] = ["No verified backup within 26 hours"]
        monitor.write_text(json.dumps(self.sample))
        (deploy / "state.json").write_text(json.dumps(self.deploy))
        (deploy / "report/workflow.json").write_text(json.dumps(self.workflow))
        before = {p: p.read_bytes() for p in self.root.rglob("*")
                  if p.is_file() and p != self.root / "state.json"}
        with patch.multiple(a, MONITOR=monitor, DEPLOY=deploy), patch.object(a.time, "time", return_value=self.now), \
                patch.object(a, "send", side_effect=TimeoutError()) as send:
            a.tick({}, "fake")
            send.assert_called_once()
        self.assertEqual({p: p.read_bytes() for p in before}, before)

    def test_gateway_needs_sustained_error(self):
        self.sample["alerts"] = ["Gateway returned 502 in the last two minutes"]
        self.tick()
        self.tick()
        self.assertFalse(self.posts)
        self.tick()
        self.assertIn("Persistent 502", self.posts[0][0])

    def test_game_health_privacy_and_staleness(self):
        secret = "PRIVATE @everyone https://example.invalid/"
        self.sample["alerts"] = ["Disk space warning " + secret, secret]
        self.sample["game"] = dict(at=self.now, incidents={"ships": "warning", secret: "critical",
                                                           "api_errors": "critical", "research": secret})
        self.deploy["live"].update(run=secret, build=secret, summary=secret)
        self.tick()
        self.assertIn("Shipyards", self.posts[0][0])
        self.assertIn("Server errors", self.posts[0][0])
        del self.sample["game"]
        self.tick()
        self.assertIn("Game sampling", self.posts[1][0])
        self.assertNotIn("Resolved", self.posts[1][0])
        self.sample["game"] = dict(at=self.now, incidents={})
        self.tick()
        self.assertIn("Resolved · Shipyards", self.posts[2][0])
        self.assertNotIn(secret, str(self.posts))

    def test_retries_across_restarts_without_replaying_cleared_alerts(self):
        original = self.sender
        self.sender = Mock(side_effect=[TimeoutError(), a.Deferred(190)])
        self.sample["alerts"] = ["No verified backup within 26 hours"]
        self.tick()
        self.tick(59)
        self.assertEqual(self.sender.call_count, 1)
        self.tick(1)
        first, second = self.sender.call_args_list
        self.assertEqual(first.args[1], second.args[1])
        self.sender = original
        self.tick(189)
        self.assertFalse(self.posts)
        self.tick(1)
        self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertEqual(self.posts[0][1], first.args[1])
        self.sender = Mock(side_effect=TimeoutError())
        self.sample["alerts"].append("CPU above 35% for 10 minutes")
        self.tick()
        self.sender = original
        self.sample["alerts"].pop()
        self.tick(900)
        self.assertEqual(len(self.posts), 1)


class Destination(unittest.TestCase):
    def setUp(self):
        self.config = dict(guild="1"*18, channel="2"*18, owner="3"*18, bot="4"*18)
        c = self.config
        self.server = dict(id=c["guild"], owner_id=c["owner"], roles=[
            dict(id=c["guild"], permissions="0")])
        self.channel = dict(id=c["channel"], guild_id=c["guild"], name="server-alerts", type=0,
                            permission_overwrites=[dict(id=c["guild"], type=0, deny="1024", allow="0"),
                                                   dict(id=c["bot"], type=1, deny="0", allow="3072")])
        self.me = dict(id=c["bot"], bot=True)
        self.posts = []
        mock = patch.object(a, "request", self.request)
        mock.start()
        self.addCleanup(mock.stop)

    def request(self, token, path, payload=None):
        if payload:
            self.assertEqual(path, "/channels/" + self.config["channel"] + "/messages")
            self.posts.append(payload)
            return dict(channel_id=self.config["channel"], id="ack")
        if path == "/users/@me":
            return self.me
        if "/members/" in path:
            return dict(roles=[])
        if path.startswith("/guilds/"):
            return self.server
        return self.channel

    def test_revalidate_before_every_post(self):
        a.send(self.config, "fake", "Test", "key")
        self.assertEqual(self.posts[0]["allowed_mentions"]["parse"], [])
        self.assertTrue(self.posts[0]["enforce_nonce"])
        self.assertEqual(self.posts[0]["nonce"], "key")
        self.channel["permission_overwrites"].append(dict(id="9"*18, type=0, allow="1024", deny="0"))
        with self.assertRaises(a.Deferred):
            a.send(self.config, "fake", "Test", "key")
        self.assertEqual(len(self.posts), 1)

    def test_fail_closed(self):
        for obj, change in [(self.me, {"id": "other"}), (self.server, {"owner_id": "other"}),
                            (self.server["roles"][0], {"permissions": "8"}),
                            (self.channel, {"type": 5}), (self.channel, {"id": "other"}),
                            (self.channel, {"guild_id": "other"}), (self.channel, {"name": "general"}),
                            (self.channel["permission_overwrites"][0], {"deny": "0"}),
                            (self.channel["permission_overwrites"][1], {"allow": "8"}),
                            (self.channel["permission_overwrites"][1], {"id": "other"})]:
            with self.subTest(change=change), patch.dict(obj, change), self.assertRaises(a.Deferred):
                a.send(self.config, "fake", "Test", "key")
        self.assertFalse(self.posts)


class Network(unittest.TestCase):
    def test_discord_rate_limit(self):
        with patch.object(a.http.client, "HTTPSConnection") as connection:
            response = connection.return_value.getresponse.return_value
            response.status = 429
            response.getheader.return_value = None
            response.read.return_value = b'{"retry_after": 136.5}'
            with self.assertRaises(a.Deferred) as caught:
                a.request("fake", "/users/@me")
            self.assertEqual(caught.exception.delay, 137)
            connection.return_value.close.assert_called_once()
