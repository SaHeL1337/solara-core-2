#!/usr/bin/env python3
"""Read-only game checks. Store alerts locally and emit state changes to journald."""
from datetime import datetime
import json
import re
import os
import subprocess
import time
from pathlib import Path

ROOT = Path("/root/solara-core")
STATE = Path("/var/lib/solara-monitor")
SERVICES = ("frontend", "nginx", "backend", "worker", "bots", "db", "certbot", "pgadmin")


def run(*args, timeout=8):
    return subprocess.run(args, cwd=ROOT, timeout=timeout, check=True, text=True,
                          stderr=subprocess.DEVNULL, stdout=subprocess.PIPE).stdout


def write(path, content):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(content)
    tmp.replace(path)


def resources(prev, current, alerts):
    cpu = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    total, idle = sum(cpu), cpu[3] + cpu[4]
    current.update(total=total, idle=idle)
    elapsed = current["time"] - prev.get("time", 0)
    delta = total - prev.get("total", total)
    continuous = 0 < elapsed <= 150 and delta > 0
    busy = continuous and 1 - (idle - prev["idle"]) / delta >= 0.35
    mem = dict(re.findall(r"^(MemTotal|MemAvailable):\s+(\d+)", Path("/proc/meminfo").read_text(), re.M))
    pressure = int(mem["MemAvailable"]) < int(mem["MemTotal"]) * .10
    for name, high, period, message in (
        ("cpu", busy, 600, "CPU above 35% for 10 minutes"),
        ("ram", pressure, 300, "Available memory below 10% for 5 minutes"),
    ):
        current[name] = elapsed + prev.get(name, 0) if continuous and high else 0
        if current[name] >= period:
            alerts.add(message)
    for path in {"/", "/var/lib/docker", str(ROOT / "data/backups")}:
        disk_pressure(os.statvfs(path), alerts)


def disk_pressure(stats, alerts):
    # Match df by excluding blocks reserved for the operating system.
    used = stats.f_blocks - stats.f_bfree
    free = stats.f_bavail * stats.f_frsize
    available_total = used + stats.f_bavail
    if used >= .95 * available_total or free <= 2 * 2**30:
        alerts.add("Critical disk pressure (95% used or at most 2 GiB free)")
    elif used >= .80 * available_total or free <= 6 * 2**30:
        alerts.add("Disk space warning (80% used or at most 6 GiB free)")
    if stats.f_files and stats.f_favail <= .15 * stats.f_files:
        alerts.add("Less than 15% of filesystem inodes available")


def containers(prev, current, alerts):
    fmt = ('{{.Name}} {{.Id}} {{.State.Status}} {{.State.StartedAt}} {{.RestartCount}} '
           '{{with index .State "Health"}}{{.Status}}{{else}}none{{end}}')
    names = run("docker", "ps", "-aq", "--filter", "label=com.docker.compose.project=solara-core").split()
    if not names:
        alerts.add("No Solara containers found")
        return
    rows = {r.split()[0]: r.split()[1:] for r in run("docker", "inspect", "-f", fmt, *names).splitlines()}
    checks = current.setdefault("checks", {})
    for service in SERVICES:
        row = rows.get("/solara-core-" + service + "-1")
        if not row:
            checks[service] = "unhealthy"
            alerts.add(service + " missing")
            continue
        ident, status, started, count, health = row
        checks[service] = ("healthy" if health == "healthy" or service == "frontend" and health == "none"
                           else "unavailable")
        if status != "running" or health == "unhealthy":
            checks[service] = "unhealthy"
            alerts.add(service + " stopped or unhealthy")
        old = prev.get(service, {})
        until = old.get("until", 0)
        if (old.get("id") == ident and old["started"] != started) or (int(count) and old.get("count") != count):
            until = current["time"] + 86400
        if until > current["time"]:
            alerts.add(service + " restarted within 24 hours")
        current[service] = dict(id=ident, started=started, count=count, until=until)
    # Only use the HTTP status column, never log URLs or client addresses here.
    log = run("docker", "logs", "--timestamps", "--since", "2m", "--tail", "3000", "solara-core-nginx-1")
    current["apiSpike"] = api_spike(log, current["time"])
    if re.search(r'HTTP/[0-9.]+" 502 ', log):
        alerts.add("Gateway returned 502 in the last two minutes")


def api_spike(log, now):
    # Only retain a boolean, never requests, IP addresses or raw errors.
    # Exclude monitoring itself to avoid a failed readiness check feeding back.
    buckets = [0, 0]
    for line in log.splitlines():
        if not re.match(r'[^"]*"[A-Z]+ /api/(?!(?:ready|health)/?[ ?])[^"]* HTTP/[0-9.]+" 5[0-9]{2} ', line):
            continue
        try:
            age = now - datetime.fromisoformat(line.partition(" ")[0].replace("Z", "+00:00")).timestamp()
        except ValueError:
            continue
        if 0 <= age < 120:
            buckets[int(age // 60)] += 1
    return min(buckets) >= 5


QUEUES = ("arrivals", "returns", "buildings", "ships", "research")
JOBS = ("worker", *QUEUES, "production", "settlement")


def worker_sample(now):
    try:
        # Fixed commands, size limit, and no shell interpolation of worker data.
        raw = run("docker", "exec", "solara-core-worker-1", "head", "-c", "8192",
                  "/tmp/game-health.json", timeout=3)
        sample = json.loads(raw)
        if (isinstance(sample, dict) and type(sample.get("at")) is int
                and -5 <= now - sample["at"] <= 60 and type(sample.get("botsEnabled")) is bool
                and isinstance(sample.get("lastSuccess"), dict) and isinstance(sample.get("repeated"), list)):
            return sample
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError):
        pass
    return {}


def game_health(prev, current, alerts):
    now = current["time"]
    sample = worker_sample(now)
    old = prev.get("game", {})
    since = current["trackingSince"] = prev.get("trackingSince", now)
    bots = sample.get("botsEnabled", old.get("botsEnabled", True))
    success, incidents, overdue = {}, {}, {}

    def record(name, stamp, core=True):
        if type(stamp) is not int or not 0 < stamp <= now + 5:
            stamp = old.get("lastSuccess", {}).get(name)
            # Missing input does not confirm recovery from a known incident.
            if name in old.get("incidents", {}):
                incidents[name] = old["incidents"][name]
        if stamp:
            success[name] = stamp
        age = now - (stamp or since)
        if age > 180 and core:
            incidents[name] = "critical"
        elif age > 90 or name in sample.get("repeated", []):
            incidents.setdefault(name, "warning")

    for name in JOBS:
        record(name, sample.get("lastSuccess", {}).get(name), name not in ("production", "settlement"))
    if bots:
        try:
            tick = int(run("docker", "exec", "solara-core-bots-1", "stat", "-c", "%Y",
                           "/tmp/last-tick", timeout=3))
        except (OSError, ValueError, subprocess.SubprocessError):
            tick = None
        record("bots", tick, False)

    backlog = sample.get("backlog")
    if isinstance(backlog, dict):
        for name in QUEUES:
            item = backlog.get(name, {})
            if not isinstance(item, dict):
                break
            count, delay = item.get("count", 0), item.get("oldestSeconds", 0)
            if (type(count) is not int or not 0 <= count <= 1000 or
                    type(delay) is not int or not 0 <= delay <= now or bool(count) != bool(delay)):
                break
            overdue[name] = dict(count=count, oldestSeconds=delay)
            if count >= 10 and delay >= 300:
                incidents[name] = "critical"
            elif count:
                incidents.setdefault(name, "warning")
    if len(overdue) != len(QUEUES):
        overdue.clear()
        for name in QUEUES:
            previous = old.get("incidents", {}).get(name)
            if previous == "critical" or (previous == "warning" and name not in incidents):
                incidents[name] = previous
    record("sampling", sample.get("at") if overdue else None)
    if current["checks"].get("db") == "healthy":
        record("database", now)
    else:
        record("database", None)
    record("api_errors", now if current.get("apiSpike") is False else None, False)
    if current.get("apiSpike"):
        incidents["api_errors"] = "warning"
    current["game"] = dict(at=now, incidents=incidents, lastSuccess=success,
                           overdue=overdue, botsEnabled=bots)
    for name, severity in incidents.items():
        alerts.add(f"Game {severity}: {name}")


def web(alerts, checks=None):
    for path, expected in (("/", '<div id="root">'), ("/api/health", "OK")):
        service = "frontend" if path == "/" else "backend"
        try:
            body = run("curl", "--max-time", "6", "--fail", "--silent", "--max-filesize", "65536",
                       "https://solara-core.de" + path)
            if expected in body:
                continue
            alerts.add("Unexpected HTTPS response for " + path)
        except subprocess.SubprocessError:
            alerts.add("HTTPS check failed for " + path)
        if checks is not None:
            checks[service] = "unhealthy"


def maintenance(alerts):
    if Path("/var/lib/solara-deploy/alert").exists():
        alerts.add("Solara deployment needs attention. Check deploy status and journal.")
    backups = (ROOT / "data/backups").glob("solara-????????T??????Z.dump")
    newest = max((p.stat().st_mtime for p in backups if p.stat().st_size), default=0)
    if time.time() - newest > 26 * 3600:
        alerts.add("No verified backup within 26 hours")
    for unit in ("solara-backup.service", "solara-images.service", "solara-image-cleanup.service"):
        if run("systemctl", "show", "-p", "Result", "--value", unit).strip() != "success":
            alerts.add(unit + " failed")
    for unit in ("solara-backup.timer", "solara-images.timer", "solara-image-cleanup.timer", "apt-daily-upgrade.timer"):
        if run("systemctl", "show", "-p", "ActiveState", "--value", unit).strip() != "active":
            alerts.add(unit + " inactive")
    if run("systemctl", "show", "-p", "UnitFileState", "--value", "docker.service").strip() != "enabled":
        alerts.add("Docker is not enabled at boot")
    run("nft", "list", "table", "inet", "solara")


def main():
    state = STATE / "state.json"
    previous = json.loads(state.read_text()) if state.exists() else {}
    current = {"time": int(time.time()), "checks": {}}
    alerts = set()
    for check, args in [(resources, (previous, current)), (containers, (previous, current)),
                        (game_health, (previous, current)), (web, ()), (maintenance, ())]:
        try:
            if check is web:
                web(alerts, current["checks"])
            else:
                check(*args, alerts)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            if check is web:
                for name in ("frontend", "backend"):
                    current["checks"].pop(name, None)
            alerts.add(f"{check.__name__} check failed ({type(error).__name__})")
    old = set(previous.get("alerts", []))
    for message in sorted(alerts - old):
        print("<3>ALERT " + message)
    for message in sorted(old - alerts):
        print("<6>Recovered — " + message)
    current["alerts"] = sorted(alerts)
    write(state, json.dumps(current))
    write(STATE / "notice", "".join("Solara alert — " + msg + "\n" for msg in sorted(alerts)))


if __name__ == "__main__":
    main()
