"""Private operator alerts. Read snapshots only. No Docker or deployment locks."""
import fcntl
import http.client
import json
import math
import os
from pathlib import Path
import re
import secrets
import sys
import time
from typing import NamedTuple

BASE = Path("/var/lib/solara-alerts")
DEPLOY = Path("/var/lib/solara-deploy")
MONITOR = Path("/var/lib/solara-monitor/state.json")
SETTINGS = Path("/etc/solara-alerts/channel.json")
RUN = "https://github.com/SaHeL1337/solara-core-2/actions/runs/"
SERVICES = {"db": "Database", "frontend": "Website", "backend": "API",
            "worker": "Game worker", "bots": "Bot worker", "nginx": "Gateway"}
GAME = {"worker": "Game worker", "bots": "Bot worker", "buildings": "Construction",
        "ships": "Shipyards", "research": "Research", "arrivals": "Fleet arrivals",
        "returns": "Fleet returns", "production": "Production", "settlement": "Settlement",
        "api_errors": "Server errors", "database": "Database", "sampling": "Game sampling"}
WARNING, CRITICAL = 1, 2


class Problem(NamedTuple):
    level: int
    detail: str
    delay: int = 0
    # Notify again when an attempted build changes or recovery is confirmed.
    phase: str = ""


def integer(value):
    return value if type(value) is int and 0 < value < 2**63 else 0


def clock(value):
    return int(value) if type(value) in (float, int) and 0 < value < 2**63 else 0


def fresh(at, now, limit=180):
    return bool(integer(at)) and -10 <= now - at <= limit


def release(item):
    build = integer(item.get("build"))
    run = integer(item.get("run"))
    label = f"#{build}" if build else "unknown build"
    return f"[{label}](<{RUN}{run}>)" if run else label


def host_signals(state, sample, now):
    """No monitor output, URL, log text, service ID or exception enters a message."""
    found = {}
    checks = sample.get("checks", {})
    alerts = set(sample.get("alerts", []))
    if not fresh(sample.get("time"), now):
        return {"Health monitor": Problem(CRITICAL, "No recent sample. Check the monitor timer.")}, "unknown"
    if (not all(key in checks for key in SERVICES)
            or any(a.startswith(("containers check failed", "web check failed")) for a in alerts)):
        found["Health monitor"] = Problem(CRITICAL, "Cannot check services. Inspect the monitor.")
    if "No Solara containers found" in alerts:
        found["Game services"] = Problem(CRITICAL, "Containers missing. Check Docker.", 60)

    # The monitor remembers a restart for 24 hours. Count only distinct changes
    # within the same container so a recreated service is never a crash loop.
    restarts = state.setdefault("restarts", {})
    for service, label in SERVICES.items():
        if service == "bots" and (sample.get("game") or {}).get("botsEnabled") is False:
            continue
        if checks.get(service) == "unhealthy":
            found[label] = Problem(CRITICAL, "Unhealthy. Check the service.", 60)
        elif service != "nginx" and checks.get(service) == "unavailable":
            # Docker reports no healthcheck for nginx. Other services should
            # progress beyond 'starting' within the configured startup grace.
            found[label] = Problem(WARNING, "Health unavailable. Check the service.", 180)
        row = sample.get(service, {})
        until = integer(row.get("until"))
        if not until or until <= now:
            restarts.pop(service, None)
            continue
        last = restarts.get(service, {})
        same = last.get("id") == row.get("id")
        count = str(row.get("count", ""))
        repeated = (bool(re.fullmatch(r"[0-9]{1,10}", count)) and int(count) >= 2) or (
            same and bool(last) and (last.get("repeated") or until > last["until"]))
        restarts[service] = dict(id=row.get("id"), until=until, repeated=repeated)
        if repeated:
            found[label + " restarts"] = Problem(WARNING, "Repeated restarts. Inspect service logs.")

    if "Gateway returned 502 in the last two minutes" in alerts:
        found.setdefault("Gateway", Problem(WARNING, "Persistent 502 responses. Check upstreams.", 120))
    game = sample.get("game")
    if game is not None or state.get("game_seen"):
        state["game_seen"] = True
        if not (game and fresh(game.get("at"), now) and isinstance(game.get("incidents"), dict)):
            found["Game sampling"] = Problem(WARNING, "Data stale. Check game monitoring.")
        else:
            for code, label in GAME.items():
                severity = game.get("incidents", {}).get(code)
                level = {"warning": WARNING, "critical": CRITICAL}.get(severity)
                if level and (label not in found or level > found[label].level):
                    found[label] = Problem(level, "Processing impaired. Check Admin → Deployments.")
    if any(issue.level == CRITICAL for issue in found.values()):
        health = "unhealthy"
    else:
        health = "degraded" if found else "healthy"

    for prefix, label, level, action in (
        ("Disk space warning", "Disk space", WARNING, "Review disk usage."),
        ("Critical disk pressure", "Disk space", CRITICAL, "Free space before deploying."),
        ("Less than 15% of filesystem inodes", "Inodes", WARNING, "Review file counts."),
        ("CPU above", "Sustained CPU load", WARNING, "Inspect workloads."),
        ("Available memory below", "Memory pressure", WARNING, "Inspect workloads."),
        ("No verified backup", "Backups", CRITICAL, "Overdue. Verify the scheduled dump."),
        ("solara-backup.", "Backups", CRITICAL, "Check the backup service and timer."),
        (("solara-image", "apt-daily-upgrade.timer", "Docker is not enabled",
          "maintenance check failed", "resources check failed", "pgadmin ", "certbot "),
         "Maintenance", WARNING, "Review local maintenance alerts."),
    ):
        if any(a.startswith(prefix) for a in alerts):
            found[label] = Problem(level, action)
    return found, health


def deploy_signals(state, deploy, workflow, modified, switching, now, maintenance):
    found = {}
    live = deploy.get("live", {})
    pending = deploy.get("pending") or {}
    events = deploy.get("events") or []
    latest = events[0] if events else {}
    new_live = latest.get("status") == "live" and latest.get("commit") == live.get("commit")
    current = deploy.get("completed")
    if live and not switching:
        if "seen" in state and current != state["seen"]:
            state.pop("notice", None)
            if current and new_live and fresh(live.get("deployedAt"), now, 900):
                state["notice"] = dict(id=current, at=now)
        state["seen"] = current

    paused = deploy.get("paused")
    if not live:
        found["Deployment monitor"] = Problem(CRITICAL, "Missing state. Check the deployer.")
        return found
    if not paused and not fresh(modified, now, 900 if pending or switching else 300):
        found["Deployment monitor"] = Problem(WARNING, "No recent check. Inspect the deployment timer.")
    if not fresh(workflow.get("at"), now, 300):
        if not (paused and maintenance):
            found["Release observer"] = Problem(WARNING, "No recent workflow observation. Check the timer.")
    else:
        candidate = workflow.get("candidate") or {}
        if (candidate.get("status") == "failed"
                and candidate.get("commit") not in (deploy.get("floor"), live.get("commit"))
                and integer(candidate.get("build")) > integer(live.get("build"))):
            stage = {"publish": "publication", "playtest": "playtest"}.get(candidate.get("phase"), "workflow")
            found["Main build"] = Problem(WARNING, f"{release(candidate)} {stage} failed. Check Actions.",
                                          phase=release(candidate))

    target = release(pending)
    progress = [deploy.get("candidate"), pending.get("status"), pending.get("commit"), switching]
    if pending and not paused:
        if progress != state.get("progress"):
            started = clock(deploy.get("since")) or now
            state["advanced"] = now if "progress" in state or state.pop("was_paused", False) else started
        state["progress"] = progress
    else:
        state.pop("progress", None)
        state.pop("advanced", None)
        state["was_paused"] = bool(paused)
    if pending.get("status") == "failed":
        restored = (not switching and latest.get("status") == "restored"
                    and latest.get("commit") == live.get("commit")
                    and len(events) > 1 and events[1].get("status") == "failed"
                    and events[1].get("commit") == pending.get("commit"))
        status = "Rollback verified." if restored else "Recovery unconfirmed."
        action = "Paused. Review before resuming." if paused else "Review the failed build."
        found["Deployment"] = Problem(CRITICAL, f"{target} failed. {status} {action}", phase=target+status)
    elif pending.get("status") == "manual":
        found["Deployment"] = Problem(WARNING, f"{target} held for manual review. Check the release.",
                                      phase="manual"+target)
    elif paused:
        if latest.get("status") == "rolled_back" and latest.get("commit") == live.get("commit"):
            prior = (deploy.get("history") or [{}])[0]
            found["Deployment"] = Problem(
                WARNING, f"Operator rollback from {release(prior)} verified. Paused. Check before resuming.",
                phase="rollback")
        elif not maintenance:
            found["Deployment"] = Problem(WARNING, "Paused. Check before resuming.", phase="paused")
    elif deploy.get("reason") == "release superseded during preparation":
        # The controller will pick up a newer tag on its next poll.
        state.pop("progress", None)
        state.pop("advanced", None)
    elif deploy.get("failures"):
        found["Deployment"] = Problem(CRITICAL, f"{target} release check or deployment failed. Inspect the deployer.",
                                      phase="failed"+target)
    elif pending and now - state["advanced"] >= 900:
        found["Deployment"] = Problem(WARNING, f"{target} stalled for 15 minutes. Check the deployer.",
                                      phase="stalled"+target)
    return found


def changes(state, found, frozen, now, sample_time):
    """Keep one current edge per incident, coalescing any missed transitions."""
    opened = state.setdefault("open", {})
    updates = []
    for key in list(opened):
        if key in found or key in frozen:
            continue
        entry = opened[key]
        if not entry.get("sent"):
            del opened[key]  # Cleared while offline or inside grace period.
            continue
        entry.setdefault("end", now)
        duration = max(0, (entry["end"] - entry["start"]) // 60)
        updates.append((0, key, "resolved", f"Resolved · {key} · {duration}m"))
    for key, issue in found.items():
        entry = opened.setdefault(key, dict(start=sample_time if issue.delay else now, sent=0))
        entry.pop("end", None)
        if issue.delay and sample_time - entry["start"] < issue.delay:
            continue
        if entry["sent"] >= issue.level and entry.get("phase") == issue.phase:
            continue
        severity = "Critical" if issue.level == CRITICAL else "Warning"
        elapsed = (now - entry["start"]) // 60
        updates.append((issue.level, key, issue.phase, f"{severity} · {key} · {elapsed}m — {issue.detail}"))
    return sorted(updates, reverse=True)


def observe(state, sample, deploy, workflow, modified, switching, now, maintenance=False, info=True):
    found, health = host_signals(state, sample, now)
    releases = deploy_signals(state, deploy, workflow, modified, switching, now, maintenance)
    live = deploy.get("live", {})
    if switching:
        health = "switching"
        started = state.setdefault("switch_start", now)
        if now - started < 120:
            for key in (set(GAME.values()) | set(SERVICES.values()) | {"Game services"}):
                if key not in state.get("open", {}):
                    found.pop(key, None)
    else:
        state.pop("switch_start", None)
    # Missing observations are never proof of recovery.
    frozen = set()
    for key in state.get("open", {}):
        if key == "Main build":
            unknown = (not fresh(workflow.get("at"), now, 300) or not live
                       or (workflow.get("candidate") or {}).get("status") in ("testing", "building"))
        elif key in ("Deployment", "Release observer"):
            unknown = not live or "Deployment monitor" in releases or maintenance
        elif key == "Deployment monitor":
            unknown = False
        else:
            unknown = "Health monitor" in found or (key in GAME.values() and "Game sampling" in found)
        if unknown:
            frozen.add(key)
    updates = changes(state, {**found, **releases}, frozen, now, integer(sample.get("time")))
    notice = state.get("notice", {})
    if not info or not fresh(notice.get("at"), now, 900):
        state.pop("notice", None)
    elif not switching and live and deploy.get("completed") == notice["id"]:
        updates.append((-1, "notice", release(live), f"Info · {release(live)} passed rollout health checks."))
    return updates, f"Live {release(live)} · Game {health}"


class Deferred(Exception):
    def __init__(self, delay=0):
        self.delay = delay


def request(token, path, payload=None):
    """Fixed origin, no redirects and no response bodies or tokens in logs."""
    con = http.client.HTTPSConnection("discord.com", timeout=5)
    try:
        headers = {"Authorization": "Bot " + token, "Content-Type": "application/json",
                   "User-Agent": "DiscordBot (https://github.com/SaHeL1337/solara-core-2, 1.0)"}
        con.request("GET" if payload is None else "POST", "/api/v10" + path,
                    json.dumps(payload) if payload else None, headers)
        res = con.getresponse()
        data = res.read(1024 * 1024)
        if res.status == 429:
            retry = res.getheader("Retry-After") or json.loads(data)["retry_after"]
            raise Deferred(math.ceil(float(retry)))
        if res.status != 200:
            raise Deferred()
        return json.loads(data)
    finally:
        con.close()


def require(condition):
    if not condition:
        raise Deferred(300)


def validate(config, token):
    """Verify the pinned owner, bot, guild and effective privacy before each POST."""
    guild, owner, bot, channel = (config[key] for key in ("guild", "owner", "bot", "channel"))
    require(all(re.fullmatch(r"[1-9]\d{14,19}", x) for x in (guild, owner, bot, channel)))
    require(len({guild, owner, bot, channel}) == 4)
    identity = request(token, "/users/@me")
    require(identity["id"] == bot and identity["bot"] is True)
    server = request(token, "/guilds/" + guild)
    require(server["id"] == guild and server["owner_id"] == owner)
    member = request(token, f"/guilds/{guild}/members/{bot}")
    roles = {r["id"]: int(r["permissions"]) for r in server["roles"]}
    # Reject privileged credentials even when the channel itself is private.
    for role in [guild, *member["roles"]]:
        require(not roles[role] & (8 | 16 | 32 | (1 << 28) | (1 << 29)))
    destination = request(token, "/channels/" + channel)
    require(destination["guild_id"] == guild and destination["id"] == channel
            and destination["type"] == 0 and destination["name"] == "server-alerts")
    view, send = 1024, 2048
    seen = set()
    for row in destination["permission_overwrites"]:
        principal = row["id"]
        allow, deny = int(row["allow"]), int(row["deny"])
        require(principal not in seen and allow >= 0 and deny >= 0 and not allow & deny)
        seen.add(principal)
        if principal == guild:
            require(row["type"] == 0 and deny & view)
        elif principal == bot:
            require(row["type"] == 1 and allow == view | send)
        else:
            require(principal == owner and row["type"] == 1)
    require(guild in seen and bot in seen)
    return channel


def send(config, token, content, nonce):
    channel = validate(config, token)
    payload = dict(content=content, allowed_mentions=dict(parse=[], replied_user=False),
                   nonce=nonce, enforce_nonce=True, flags=4)  # Suppress URL previews.
    receipt = request(token, f"/channels/{channel}/messages", payload)
    require(receipt["channel_id"] == channel and receipt["id"])


def read(path):
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def modified(path):
    try:
        return int(path.stat().st_mtime)
    except OSError:
        return 0


def save(state):
    tmp = BASE / "next"
    with tmp.open("w") as stream:
        json.dump(state, stream)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(BASE / "state.json")
    fd = os.open(BASE, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def deliver(state, updates, context, now, sender):
    """One bounded summary per tick. Retry the current incident set after downtime."""
    if not updates or now < state.get("retry", 0):
        if not updates:
            state.pop("pending", None)
        save(state)
        return
    selected = []
    body = "**Solara** · " + context
    for row in updates:
        if len(body) + len(row[3]) > 1900:
            break
        selected.append(row)
        body += "\n" + row[3]
    edges = [list(row[:3]) for row in selected]
    pending = state.get("pending", {})
    if pending.get("edges") != edges:
        pending = state["pending"] = dict(edges=edges, nonce=secrets.token_hex(12))
    save(state)  # Make the nonce durable before Discord can accept the message.
    try:
        sender(body, pending["nonce"])
    except (Deferred, OSError, http.client.HTTPException, ValueError, KeyError, TypeError) as error:
        attempts = state["attempts"] = min(5, state.get("attempts", 0) + 1)
        state["retry"] = now + max(min(900, 60 * 2**(attempts - 1)), getattr(error, "delay", 0))
        save(state)
        print("Private alert delivery deferred. Check channel permissions and connectivity.")
        return
    for level, key, phase, _ in selected:
        if key == "notice":
            del state["notice"]
        elif level == 0:
            del state["open"][key]
        else:
            state["open"][key].update(sent=level, phase=phase)
    for field in ("retry", "pending", "attempts"):
        state.pop(field, None)
    save(state)


def tick(config, token):
    now = int(time.time())
    path = BASE / "state.json"
    state = json.loads(path.read_text()) if path.exists() else {}
    deployment = DEPLOY / "state.json"
    updates, context = observe(
        state, read(MONITOR), read(deployment), read(DEPLOY / "report/workflow.json"),
        modified(deployment), (DEPLOY / "switching").exists(), now,
        maintenance=fresh(modified(BASE / "maintenance"), now, 1800),
        info=config.get("info", True))
    deliver(state, updates, context, now, lambda body, nonce: send(config, token, body, nonce))


def main():
    os.umask(0o077)
    config = json.loads(SETTINGS.read_text())
    token = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "token").read_text().strip()
    require(token and type(config.get("info", True)) is bool)
    with (BASE / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if sys.argv[1:] == ["--check"]:
            validate(config, token)
            print("Private channel verified. No message sent.")
        elif sys.argv[1:] == ["--test"]:
            send(config, token, "Solara · Private operator notification test", secrets.token_hex(12))
        elif len(sys.argv) == 1:
            tick(config, token)
        else:
            sys.exit("Use --check or --test.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Operator alerts unavailable. Check local configuration and permissions.")
