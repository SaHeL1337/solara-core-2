"""Read-only deployment dashboard. GitHub enrichment runs on a separate host timer."""
import json
from pathlib import Path
import re
import time

from release import COMMIT, REPO
from verify_release import command, require

STATE = Path("/var/lib/solara-deploy")
MONITOR = Path("/var/lib/solara-monitor/state.json")
LIMIT = 20


def identity(target):
    return {key: target.get(key) for key in ("commit", "build", "run", "attempt", "deployedAt")}


def record(state, target, status):
    # This log is committed atomically with the switch outcome, independent of image GC.
    event = dict(identity(target), status=status, at=int(time.time()))
    if status == "live":
        event["base"] = state["live"]["commit"]
    state["events"] = [event, *state.get("events", [])][:LIMIT]


def snapshot(state):
    events = state.get("events", [])
    if not events:
        events = [dict(identity(item), status="previous") for item in state["history"]]
    return dict(live=identity(state["live"]), releases=state.get("releases", []),
                events=events, floor=state["floor"],
                paused=state["paused"], pending=state.get("pending"))


def publish(directory, name, data):
    # Only this dedicated directory is bind-mounted. Atomic renames remain visible.
    tmp = directory / (name + ".tmp")
    tmp.write_text(json.dumps(data))
    tmp.chmod(0o644)
    tmp.replace(directory / (name + ".json"))


def github(*args):
    # A slow comparison or a series of timeouts must not block observations.
    # This applies to every range, including paginated links.
    directory = STATE / "report"
    try:
        refreshed = (directory / "health.json").stat().st_mtime
    except OSError:
        refreshed = 0
    if time.time() - refreshed > 30:
        publish_health(directory)
    return json.loads(command("gh", "api", *args, timeout=10))


def api(path):
    return github("repos/" + REPO + "/" + path)


def linked_issues(number):
    # Only GitHub's closing relationships count. Never parse descriptions or commit prose.
    query = """
    query($number: Int!, $after: String) {
      repository(owner: "SaHeL1337", name: "solara-core-2") {
        pullRequest(number: $number) {
          closingIssuesReferences(first: 100, after: $after) {
            nodes { number repository { nameWithOwner } }
            pageInfo { endCursor hasNextPage }
          }
        }
      }
    }"""
    issues = set()
    cursor = []
    while True:
        response = github("graphql", "-f", "query=" + query, "-F", f"number={number}", *cursor)
        result = response["data"]["repository"]["pullRequest"]["closingIssuesReferences"]
        issues.update(i["number"] for i in result["nodes"] if i["repository"]["nameWithOwner"] == REPO)
        if not result["pageInfo"]["hasNextPage"]:
            return sorted(issues)
        cursor = ["-f", "after=" + result["pageInfo"]["endCursor"]]


def changes(base, head):
    require(re.fullmatch(COMMIT, base) and re.fullmatch(COMMIT, head), "bad range")
    commits = []
    page = 1
    while True:
        result = api(f"compare/{base}...{head}?per_page=100&page={page}")
        commits.extend(item["sha"] for item in result["commits"])
        if len(commits) >= result["total_commits"]:
            break
        require(result["commits"], "incomplete comparison")
        page += 1
    pulls = {}
    for sha in commits:
        require(re.fullmatch(COMMIT, sha), "bad commit")
        for pr in api(f"commits/{sha}/pulls?per_page=100"):
            number = pr["number"]
            if (pr["merged_at"] and pr["base"]["ref"] == "main" and
                    pr["base"]["repo"]["full_name"] == REPO and number not in pulls):
                pulls[number] = dict(number=number, issues=linked_issues(number))
    return dict(commits=commits, pulls=list(pulls.values()))


def workflow():
    runs = api("actions/workflows/playtest.yml/runs?branch=main&event=push&per_page=1")
    if not runs["workflow_runs"]:
        return None
    run = runs["workflow_runs"][0]
    candidate = dict(commit=run["head_sha"], run=run["id"], attempt=run["run_attempt"],
                     build=run["run_number"])
    if run["status"] == "completed":
        # A green run may have skipped publication. Only the host can report a waiting tag.
        if run["conclusion"] not in ("failure", "timed_out", "action_required"):
            return None
        # Keep the failure visible even when the jobs API is unavailable.
        phase = "workflow"
        try:
            jobs = api("actions/runs/{run}/attempts/{attempt}/jobs".format(**candidate))["jobs"]
            for job in jobs:
                if job["name"] in ("playtest", "publish") and job["conclusion"] in (
                        "failure", "timed_out", "action_required"):
                    phase = job["name"]
                    break
        except Exception:
            pass
        return dict(candidate, status="failed", phase=phase)
    jobs = api("actions/runs/{run}/attempts/{attempt}/jobs".format(**candidate))["jobs"]
    building = any(j["name"] == "publish" and j["status"] == "in_progress" for j in jobs)
    return dict(candidate, status="building" if building else "testing")


def publish_health(directory):
    try:
        monitor = json.loads(MONITOR.read_text())
        publish(directory, "health", dict(at=monitor["time"], checks=monitor["checks"],
                                           game=monitor.get("game")))
    except (OSError, ValueError, KeyError):
        pass  # Last observation keeps its timestamp.


def enrich():
    directory = STATE / "report"
    publish_health(directory)
    state = json.loads((directory / "deployment.json").read_text())
    try:
        publish(directory, "workflow", dict(at=int(time.time()), candidate=workflow()))
    except Exception:
        print("Workflow status unavailable")
    path = directory / "changes.json"
    cache = json.loads(path.read_text()) if path.exists() else {}
    ranges = {e["base"] + "..." + e["commit"] for e in state["events"] if e.get("base")}
    cache = {key: value for key, value in cache.items() if key in ranges}
    for key in sorted(ranges - cache.keys()):
        try:
            cache[key] = changes(*key.split("..."))
            publish(directory, "changes", cache)
        except Exception:
            print("Release links unavailable")


if __name__ == "__main__":
    enrich()
