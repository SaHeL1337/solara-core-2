"""Public copy shared by the trusted deployment controller and the host-local notifier."""
import json
import os
from pathlib import Path
import re
import tempfile
import time

DISCORD = Path("/root/.config/solara-discord")
STATE = Path("/var/lib/solara-deploy")
GENERIC = "A new game update is live."
DRAFT = "public-note.json"
SERVICES = ("frontend", "backend", "worker", "bots")


def valid(summary):
    return (isinstance(summary, str) and 0 < len(summary) <= 500 and summary.isprintable()
            and not re.search(r"[@<>]|https?://", summary, re.I))


def stage(summary, commit=None):
    """Call only from the operator-approved note command, under the notifier's lock."""
    if commit is not None and not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("Expected the complete release commit")
    text = " ".join(summary.split())
    if not valid(text):
        raise ValueError("Supply 1–500 plain-text characters without mentions or links")
    data = dict(id=os.urandom(16).hex(), expires=int(time.time()) + 7200, summary=text, commit=commit)
    with tempfile.NamedTemporaryFile(mode="w", dir=DISCORD, delete=False) as tmp:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    Path(tmp.name).replace(DISCORD / DRAFT)


def clear():
    (DISCORD / DRAFT).unlink(missing_ok=True)


def bind(directory, state, job):
    # Snapshot before switching. Later edits, expiry and delivery retries cannot change this release.
    try:
        draft = json.loads((directory / DRAFT).read_text())
        if (draft["expires"] > time.time() and draft["id"] != state.get("usedDraft")
                and draft.get("commit") in (None, job["commit"]) and valid(draft["summary"])):
            job.update(draftId=draft["id"], summary=draft["summary"])
    except (OSError, ValueError, TypeError, KeyError):
        pass


def consume(state, job):
    if job.get("draftId"):
        state["usedDraft"] = job["draftId"]


def confirmed(state, job, target):
    """Persist only confirmed forward releases. Rollback keeps the original notes and dates."""
    if "releases" not in state:
        # A previous controller already tracked verified builds but had no approved copy.
        prior = [e for e in state.get("events", []) if e["status"] == "live"]
        state["releases"] = [
            dict(build=e["build"], deployedAt=e["deployedAt"], summary=GENERIC)
            for e in (prior or [state["live"]]) if e.get("build") and e.get("deployedAt")
        ][:10]
    if job["rollback"]:
        state.pop("announcement", None)
        return
    consume(state, job)
    state["announcement"] = job["id"]
    target["summary"] = job.get("summary", GENERIC)
    if target.get("build"):
        releases = [item for item in state.get("releases", []) if item["build"] != target["build"]]
        public = {key: target[key] for key in ("build", "deployedAt", "summary")}
        state["releases"] = [public, *releases][:10]


def announcement(images, previous):
    """Resolve the existing notifier's healthy image group while holding the deployment lock."""
    if (STATE / "switching").exists():
        return None
    state = json.loads((STATE / "state.json").read_text())
    live = state["live"]
    if (not state.get("announcement") or state["announcement"] != state.get("completed")
            or any(images.get(s) != live["ids"][s] for s in SERVICES)
            or all(images.get(s) == previous.get(s) for s in SERVICES)):
        return None
    build = live.get("build")
    heading = "Solara Core · Alpha" + (f" #{build}" if build else "")
    return dict(heading=heading, summary=live["summary"])
