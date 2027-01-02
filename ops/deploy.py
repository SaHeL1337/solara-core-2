"""Serialized host-side release controller. See DEPLOY.md before activation."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sys
import time

import bootstrap
import monitor
import patch_notes
import release_status as report
from release import COMMIT, DIGEST
from verify_release import Hold, command, latest, require, verify

STATE = Path("/var/lib/solara-deploy")
CONFIG = Path("/etc/solara-deploy")
DISCORD = Path("/root/.config/solara-discord")
BACKUP = Path("/root/solara-core/data/backups")
PROJECT = "solara-core"
SERVICES = ("frontend", "backend", "worker", "bots")
LOCK = "/run/lock/solara-images.lock"
GIB = 2**30


@contextmanager
def locked(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def sync(directory):
    fd = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write(path, data):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w") as stream:
        json.dump(data, stream)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)
    sync(path.parent)


def save(state):
    write(STATE / "state.json", state)
    if (STATE / "report").is_dir():
        try:
            report.publish(STATE / "report", "deployment", report.snapshot(state))
        except OSError:
            print("Deployment report unavailable", file=sys.stderr)


def compose(*args, override=False):
    files = ["-f", str(CONFIG / "docker-compose.yml")]
    if (CONFIG / "deployment-status.yml").is_file():
        files += ["-f", str(CONFIG / "deployment-status.yml")]
    if override:
        files += ["-f", str(STATE / "images.json")]
    return command("docker", "compose", "--project-directory", str(CONFIG),
                   "-p", PROJECT, *files, *args, timeout=300)


def image_id(ref):
    ident, platform = command("docker", "image", "inspect", "-f",
                              "{{.Id}} {{.Os}}/{{.Architecture}}", ref).split()
    require(platform == "linux/arm64" and re.fullmatch(DIGEST, ident), "wrong local image")
    return ident


def running():
    current = {}
    for service in SERVICES:
        ids = compose("ps", "-aq", service).split()
        require(len(ids) == 1, "expected one " + service)
        image, status, health = command(
            "docker", "inspect", "-f",
            "{{.Image}} {{.State.Status}} {{with .State.Health}}{{.Status}}{{else}}none{{end}}",
            ids[0]).split()
        require(status == "running" and (health == "healthy" or
                (service == "frontend" and health == "none")), service + " unhealthy")
        current[service] = image
    return current


def healthy(target):
    deadline = time.monotonic() + 240
    while True:
        try:
            require(running() == target["ids"], "unexpected running images")
            for worker in ("worker", "bots"):
                stamp = int(compose("exec", "-T", worker, "stat", "-c", "%Y", "/tmp/last-tick"))
                require(-1 <= time.time() - stamp <= 30, worker + " stale heartbeat")
            alerts = set()
            monitor.web(alerts)
            require(not alerts, "public site or API unhealthy")
            return
        except Hold:
            if time.monotonic() >= deadline:
                raise
            time.sleep(5)


def headroom(layer_bytes=None):
    size = int(compose("exec", "-T", "db", "sh", "-ec",
                       '''psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'SELECT pg_database_size(current_database())' '''))
    # Registry sizes are compressed. Budget for downloads and expansion even
    # when layers may be cached, then check actual free space before switching.
    unpack = 0 if layer_bytes is None else max(2 * GIB, 4 * layer_bytes)
    reserve = 2 * GIB + 2 * size + unpack
    for path in (BACKUP, Path("/var/lib/docker"), STATE):
        free = shutil.disk_usage(path).free
        require(free >= reserve, f"insufficient disk headroom at {path} "
                f"({free / GIB:.2f} GiB free, {reserve / GIB:.2f} GiB required)")


def backup():
    command("/opt/solara-deploy/backup", "--deployment", timeout=1800)


def switch(target, services):
    for service in services:
        require(image_id(target["refs"][service]) == target["ids"][service], "image changed")
    write(STATE / "images.json", {"services": {
        s: {"image": target["refs"][s]} for s in services}})
    # Stop the whole backend group before starting any replacement workers.
    compose("stop", *services, override=True)
    compose("up", "-d", "--no-build", "--pull", "never", "--no-deps",
            "--force-recreate", *services, override=True)
    healthy(target)


def notifier(ids, reset=False):
    # Existing notifier records Docker image IDs, including the proxy.
    path = DISCORD / "deploy.json"
    with locked(DISCORD / "lock"):
        images = dict(ids, nginx=command("docker", "inspect", "-f", "{{.Image}}",
                                        PROJECT + "-nginx-1"))
        if reset:
            write(path, {"live": images})
        else:
            require(json.loads(path.read_text())["live"] == images,
                    "waiting for Discord notifier baseline")


def finish():
    (STATE / "switching").unlink()
    sync(STATE)


def recover(state):
    job = json.loads((STATE / "switching").read_text())
    if not job["services"]:
        # Controller-only updates leave the last game announcement untouched.
        if state.get("controller") == job["controller"]:
            bootstrap.activate(job["controller"])
        finish()
        return
    if state.get("completed") == job["id"]:
        if job.get("controller"):
            bootstrap.activate(job["controller"])
        if job.get("rollback"):
            notifier(state["live"]["ids"], reset=True)
        finish()
        return
    write(STATE / "alert", "recovering interrupted or failed switch")
    if state.get("failedJob") != job["id"]:
        target = job.get("target", {"commit": job["commit"]})
        patch_notes.consume(state, job)
        report.record(state, target, "failed")
        state.update(failedJob=job["id"], pending=dict(target, status="failed"))
    state.update(paused=True, failed=job["commit"])
    save(state)
    try:
        restored = running() == state["live"]["ids"]
    except Hold:
        restored = False
    if restored:
        healthy(state["live"])
    else:
        switch(state["live"], job["services"])
    state["completed"] = job["id"]
    report.record(state, state["live"], "restored")
    save(state)
    finish()
    print(job["commit"], "rolled back, previous images healthy", flush=True)


def rollout(state, target, rollback=False, controller=None, columns=()):
    old = state["live"]
    if not rollback:
        healthy(old)
    changed = [s for s in SERVICES if old["ids"][s] != target["ids"][s]]
    if any(s != "frontend" for s in changed):
        changed = sorted(set(changed) | set(SERVICES[1:]))
    if changed and not rollback:
        notifier(old["ids"])
    if changed or columns:
        headroom()
        backup()
        headroom()
    if changed or controller:
        if not rollback:
            require(latest(state["candidate"])[1] is None, "release superseded during preparation")
        if columns:
            bootstrap.migrate(compose, columns)
        job = dict(id=os.urandom(16).hex(), commit=target["commit"], services=changed,
                   target=report.identity(target), rollback=rollback)
        if controller:
            job["controller"] = controller
        if changed and not rollback:
            patch_notes.bind(DISCORD, state, job)
        write(STATE / "switching", job)
    if changed:
        try:
            switch(target, changed)
        except Exception:
            recover(state)
            raise
        state["completed"] = job["id"]
        state["history"] = ([old] + [v for v in state["history"]
                                     if v["ids"] != target["ids"]])[:2]
        target = dict(target, deployedAt=int(time.time()))
        patch_notes.confirmed(state, job, target)
        report.record(state, target, "rolled_back" if rollback else "live")
        state["live"] = target
    state.pop("pending", None)
    if not rollback:
        state.update(floor=target["commit"], etag=state["candidate"])
    state.update(paused=rollback, failed=None)
    if controller:
        state["controller"] = controller
    save(state)
    if controller:
        bootstrap.activate(controller)
    if changed or controller:
        if rollback:
            notifier(target["ids"], reset=True)
        finish()
    print(target["commit"], "healthy" if changed else "unchanged")


def poll(state, dry):
    tag, raw = latest(None if dry else state.get("etag"))
    if raw is None:
        state.pop("candidate", None)
        state.pop("pending", None)
        return
    if not dry and tag != state.get("candidate"):
        state.update(candidate=tag, since=time.time(), pending={"status": "awaiting"})
        print("waiting for quiet period")
        return
    if not dry and time.time() - state["since"] < 90:
        return
    target = verify(raw, state.get("floor"))
    files = target.pop("bundle", None)
    sha = target["commit"]
    print(sha, "verified, manual fingerprint", target["manual"], flush=True)
    if not dry and sha != state["floor"]:
        status = "manual" if target["manual"] != state["baseline"] else "awaiting"
        if sha == state.get("failed"):
            status = "failed"
        state["pending"] = dict(report.identity(target), status=status)
        save(state)
    columns = None
    if files is not None and state.get("baseline") == target["manual"]:
        try:
            columns = bootstrap.plan(files)
        except Hold:
            if not dry:
                state["pending"] = dict(report.identity(target), status="manual")
                save(state)
            raise
        if columns is not None:
            print("controller update, additional columns:", len(columns))
    headroom(target["layer_bytes"])
    if dry:
        if state.get("live"):
            healthy(state["live"])
        else:
            healthy({"ids": running()})
        print("manual review required" if state.get("baseline") != target["manual"] else "approved")
        return
    if sha == state["floor"] and state.get("etag"):
        state["etag"] = tag
        state.pop("pending", None)
        print(sha, "already processed")
        return
    require(sha != state.get("failed"), "failed release blocked")
    require(target["manual"] == state["baseline"], "manual review required")
    controller = bootstrap.stage(files) if columns is not None else None
    state["managed"] = sorted(set(state["managed"]) | set(target["refs"].values()))
    save(state)
    for ref in sorted(set(target["refs"].values())):
        command("docker", "pull", "--platform", "linux/arm64", ref, timeout=600)
    target["ids"] = {s: image_id(ref) for s, ref in target["refs"].items()}
    rollout(state, target, controller=controller, columns=columns)


def initialize(commit, baseline):
    require(re.fullmatch(COMMIT, commit) and re.fullmatch(DIGEST, baseline), "invalid baseline")
    ids = running()
    refs = {s: "solara-local:" + ident[7:] for s, ident in ids.items()}
    local = dict(commit=commit, manual=baseline, ids=ids, refs=refs)
    healthy(local)
    notifier(ids)
    for ident, ref in set(zip(ids.values(), refs.values())):
        command("docker", "tag", ident, ref)
    save(dict(live=local, floor=commit, history=[], paused=True, baseline=baseline,
              managed=sorted(set(refs.values()))))


def control(state, action, values):
    if action == "status":
        print(json.dumps(state, indent=2), "recovery pending:", (STATE / "switching").exists())
        return
    if action == "dry-run":
        poll(state, True)
        return
    if action == "init":
        require(not state, "already initialized")
        initialize(*values)
        return
    require(state.get("live"), "initialize first")
    if (STATE / "switching").exists():
        if action == "tick" and time.time() < state.get("retry", 0):
            return
        recover(state)
        return
    if action == "pause":
        state["paused"] = True
    elif action == "approve":
        fingerprint, = values
        require(state["paused"] and re.fullmatch(DIGEST, fingerprint), "pause and supply fingerprint")
        state["baseline"] = fingerprint
    elif action == "resume":
        state.update(paused=False, retry=0, failures=0)
        (STATE / "alert").unlink(missing_ok=True)
    elif action == "rollback":
        require(state["history"], "no earlier healthy release")
        previous = state["history"][0]
        require(previous["manual"] == state["baseline"], "review previous manual baseline first")
        rollout(state, previous, True)
        return
    elif not state["paused"] and time.time() >= state.get("retry", 0):
        poll(state, False)
        state.update(failures=0, retry=0)
        state.pop("reason", None)
        (STATE / "alert").unlink(missing_ok=True)
    save(state)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices="status dry-run init tick pause approve resume rollback".split())
    parser.add_argument("values", nargs="*")
    args = parser.parse_args()
    os.umask(0o077)
    STATE.mkdir(mode=0o700, exist_ok=True)
    os.chdir(CONFIG)
    monitor.ROOT = CONFIG
    Path(LOCK).touch(exist_ok=True)
    with locked(STATE), locked(LOCK):
        path = STATE / "state.json"
        state = json.loads(path.read_text()) if path.exists() else {}
        try:
            control(state, args.action, args.values)
        except Exception as error:
            reason = str(error) if isinstance(error, Hold) else type(error).__name__
            if args.action in ("tick", "rollback"):
                write(STATE / "alert", reason)
                if path.exists():
                    state = json.loads(path.read_text())
                    count = min(state.get("failures", 0) + 1, 7)
                    delay = max(60 * 2**count, getattr(error, "delay", 0))
                    state.update(failures=count, retry=time.time() + delay, reason=reason)
                    save(state)
            sys.exit("deployment stopped: " + reason)


if __name__ == "__main__":
    try:
        main()
    except BlockingIOError:
        sys.exit("operation already in progress")
