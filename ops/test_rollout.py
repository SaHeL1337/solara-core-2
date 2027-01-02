"""Opt-in disposable Compose integration test. No public traffic or real notifier."""
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
import uuid

from test_deploy import BASE, OLD, SHA, d
from test_bootstrap import setup_controller


@unittest.skipUnless(os.getenv("SOLARA_TEST_COMPOSE") == "1", "requires ARM64 Docker")
class Rollout(unittest.TestCase):
    def test_disposable_stack(self):
        project = "solara-test-" + uuid.uuid4().hex[:12]
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.addCleanup(patch.stopall)
        patch.multiple(d, STATE=root, DISCORD=root, CONFIG=root, PROJECT=project).start()
        patch.object(d.monitor, "web").start()
        patch.object(d, "notifier").start()
        latest = patch.object(d, "latest", return_value=("tag", None)).start()
        disk = patch.object(d.shutil, "disk_usage").start()
        disk.return_value.free = 5 * d.GIB
        source = Path(__file__).with_name("backup").read_text()
        script = root / "backup"
        script.write_text(source.replace("/etc/solara-deploy", str(root))
                          .replace("/root/solara-core", str(root))
                          .replace("COMPOSE_PROJECT_NAME=solara-core", "COMPOSE_PROJECT_NAME=" + project)
                          .replace("/run/lock/solara-backup.lock", str(root / "backup.lock")))
        patch.object(d, "backup", side_effect=lambda: d.command("bash", str(script), "--deployment")).start()
        old, new = "node:22-bookworm-slim", "node:22-bookworm"
        env = dict(POSTGRES_PASSWORD=project, POSTGRES_USER="postgres", POSTGRES_DB="postgres")
        services = {"db": dict(image="postgres:15", environment=env,
                               volumes=["testdata:/var/lib/postgresql/data"],
                               healthcheck=dict(test=["CMD", "pg_isready", "-U", "postgres"],
                                                interval="1s", retries=30))}
        for name in d.SERVICES:
            services[name] = dict(image=old, tmpfs=["/tmp"], stop_grace_period="1s",
                                  command=["sh", "-c", "touch /tmp/last-tick && exec sleep 600"],
                                  healthcheck=dict(test=["CMD", "test", "-f", "/tmp/last-tick"],
                                                   interval="1s"))
        config = root / "docker-compose.yml"
        config.write_text(json.dumps(dict(services=services, volumes={"testdata": {}})))
        self.addCleanup(d.compose, "down", "-v")
        d.compose("up", "-d", "--wait", "--pull", "never")
        sql = ("exec", "-T", "db", "psql", "-U", "postgres", "-Atc")
        d.compose(*sql, "CREATE TABLE sentinel AS SELECT 42 AS n")
        files = setup_controller(root, "model sentinel {\n n Int\n}")
        files[d.bootstrap.SCHEMA] = "model sentinel {\n n Int\n arrival DateTime?\n}"
        initial = (root / "current").resolve()
        # A conflicting existing column must roll back all earlier additions.
        with self.assertRaises(d.Hold):
            d.bootstrap.migrate(d.compose, [("sentinel", "temp", "text"), ("sentinel", "n", "text")])
        self.assertEqual("1", d.compose(*sql, "SELECT count(*) FROM information_schema.columns "
                                        "WHERE table_schema='public' AND table_name='sentinel'"))
        db = d.compose("ps", "-q", "db")
        local = dict(commit=OLD, ids=d.running(), refs=dict.fromkeys(d.SERVICES, old), manual=BASE)
        state = dict(live=local, candidate="tag", history=[], baseline=BASE)
        target = dict(commit=SHA, layer_bytes=100, ids=dict.fromkeys(d.SERVICES, d.image_id(new)),
                      refs=dict.fromkeys(d.SERVICES, new), manual=BASE)
        state.update(managed=[], floor=OLD, paused=False)
        real_command = d.command

        def cached(*args, **kwargs):
            if args[:2] != ("docker", "pull"):
                return real_command(*args, **kwargs)

        def verified(*_):
            return dict(target, bundle=files)

        with patch.object(d, "verify", side_effect=verified), patch.object(d, "command", cached):
            latest.side_effect = d.Hold("registry offline")
            with self.assertRaises(d.Hold):
                d.poll(state, False)
            latest.side_effect = [("one", b"one"), ("two", b"two")]
            d.poll(state, False)
            d.poll(state, False)
            self.assertEqual(d.running(), local["ids"])
            state.update(since=0, baseline="outdated")
            latest.side_effect = None
            latest.return_value = ("two", b"two")
            with patch.object(d, "verify", side_effect=d.Hold("invalid provenance")), self.assertRaises(d.Hold):
                d.poll(state, False)
            with self.assertRaisesRegex(d.Hold, "manual review"):
                d.poll(state, False)
            state.update(baseline=BASE)
            disk.return_value.free = 4 * d.GIB
            with self.assertRaisesRegex(d.Hold, "insufficient disk headroom"):
                d.poll(state, False)
            self.assertEqual(d.running(), local["ids"])
            disk.return_value.free = 5 * d.GIB
            with patch.object(d, "backup", side_effect=d.Hold("backup")), self.assertRaises(d.Hold):
                d.poll(state, False)
            self.assertEqual(d.running(), local["ids"])
            self.assertEqual(initial, (root / "current").resolve())
            self.assertEqual("1", d.compose(*sql, "SELECT count(*) FROM information_schema.columns "
                                            "WHERE table_schema='public' AND table_name='sentinel'"))
            latest.side_effect = [("two", b"two"), ("two", None), ("two", None)]
            d.poll(state, False)
            d.poll(state, False)
            latest.side_effect = None
            latest.return_value = ("two", None)
        self.assertEqual(d.running(), target["ids"])
        self.assertEqual(initial, (root / "previous").resolve())
        self.assertNotEqual(initial, (root / "current").resolve())
        d.bootstrap.migrate(d.compose, [("sentinel", "arrival", "timestamp(3) without time zone")])
        self.assertEqual("42", d.compose(*sql, "SELECT n FROM sentinel WHERE arrival IS NULL"))
        d.control(state, "rollback", [])
        self.assertEqual(d.running(), local["ids"])
        self.assertTrue(state["paused"])
        d.write(root / "switching", dict(id="partial", commit=SHA, services=["frontend"]))
        d.compose("stop", "frontend")
        d.control(state, "tick", [])
        self.assertEqual(d.running(), local["ids"])
        state["candidate"] = "two"
        health = d.healthy

        def stale(version):
            health(version)
            if version == target:
                d.compose("exec", "-T", "bots", "touch", "-d", "@1", "/tmp/last-tick")
                with patch.object(d, "time", wraps=time) as clock:
                    clock.monotonic.side_effect = [0, 300]
                    health(version)

        with patch.object(d, "healthy", stale), self.assertRaisesRegex(d.Hold, "bots stale heartbeat"):
            d.rollout(state, target)
        self.assertTrue(state["paused"])
        self.assertEqual(state["failed"], SHA)
        self.assertEqual(d.running(), local["ids"])
        self.assertEqual(db, d.compose("ps", "-q", "db"))
        self.assertEqual("42", d.compose(*sql, "SELECT n FROM sentinel"))
        self.assertEqual(len(list((root / "data/backups/deployment").glob("*.dump"))), 3)
