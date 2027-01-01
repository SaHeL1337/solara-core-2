"""GitHub connection for the single Solara issue tracker."""

import getpass
import http.client
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

STATE = Path(os.environ.get("CREDENTIALS_DIRECTORY", "/root/.config/solara-discord"))
KEY = STATE / "github-token"
REPO = "SaHeL1337/solara-core-2"
ID = 1141779993
WEB = "https://github.com/" + REPO


class APIError(Exception):
    def __init__(self, status):
        self.status = status
        super().__init__(
            f"GitHub HTTP {status}" if status else "Could not reach GitHub"
        )


def call(path="", payload=None, method=None, token=None):
    if token is None:
        # systemd projects credentials as 0440 inside the service's private
        # mount. The original host file remains owner-only.
        forbidden = 0o037 if "CREDENTIALS_DIRECTORY" in os.environ else 0o077
        if not KEY.exists() or not KEY.stat().st_size or KEY.stat().st_mode & forbidden:
            raise APIError(401)
        token = KEY.read_text().strip()
    conn = http.client.HTTPSConnection("api.github.com", timeout=12)
    try:
        conn.request(
            method or ("POST" if payload is not None else "GET"),
            "/user" if path == "/user" else "/repos/" + REPO + path,
            None if payload is None else json.dumps(payload),
            {
                "User-Agent": "Solara-Playtest",
                "Authorization": "Bearer " + token,
                "Content-Type": "application/json",
                "Accept": "application/vnd.github+json",
            },
        )
        res = conn.getresponse()
        raw = res.read()
        if not 200 <= res.status < 300:
            raise APIError(res.status)
        return json.loads(raw) if raw else {}
    except (OSError, http.client.HTTPException, ValueError):
        raise APIError(0) from None
    finally:
        conn.close()


def check(token=None):
    data = call(token=token)
    if data["id"] != ID or not data.get("has_issues") or data.get("archived"):
        raise ValueError("Check the configured repository and its issue tracker.")
    return data["visibility"]


def connect():
    if not sys.stdin.isatty():
        raise ValueError("Use an interactive terminal.")
    token = getpass.getpass("Fine-grained GitHub token (hidden): ").strip()
    if not re.fullmatch(r"github_pat_[A-Za-z0-9_]{20,250}", token):
        raise ValueError(
            "Use a fine-grained token limited to this repository with Issues read and write."
        )
    print("Repository:", REPO, check(token))
    with tempfile.NamedTemporaryFile(mode="w", dir=STATE, delete=False) as f:
        f.write(token)
    os.replace(f.name, KEY)
    if Path("/etc/systemd/system/solara-tickets.service").exists():
        subprocess.run(
            ["/usr/bin/systemctl", "try-restart", "solara-tickets.service"], check=True
        )
    print("Saved. No issue created. Tell Codex the GitHub connection is ready.")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        connect()
    except (ValueError, APIError, KeyboardInterrupt, EOFError) as err:
        sys.exit(str(err) or "Cancelled.")


def marker(uid):
    return f"<!-- solara-report-{uid} -->"


def create(uid, title, body, retry=False):
    check()
    if retry:
        # GitHub's list can lag a successful POST. Once a submission may
        # have reached GitHub, recovery is strictly read-only.
        author = call("/user")["id"]
        matches = []
        for page in range(1, 6):
            rows = call(
                f"/issues?state=all&sort=created&direction=desc&per_page=100&page={page}"
            )
            for item in rows:
                if (
                    "pull_request" not in item
                    and item["user"]["id"] == author
                    and marker(uid) in (item.get("body") or "")
                ):
                    matches.append(item["number"])
            if matches or len(rows) < 100:
                break
        if not matches:
            raise APIError(409)
        return min(matches)
    payload = {
        "title": "[Playtest] " + title,
        "body": "Moderator summary of a Discord playtest report.\n\n"
        + "\n".join("    " + line for line in body.splitlines())
        + "\n\n"
        + marker(uid),
    }
    return call("/issues", payload)["number"]


def issue_state(item):
    if item["state"] == "closed":
        return "Closed"
    labels = {
        label["name"].lower().replace("-", " ") for label in item.get("labels", [])
    }
    return "In progress" if "in progress" in labels else "Open"


def changed(since):
    batch = []
    for page in range(1, 11):
        rows = call(
            f"/issues?state=all&sort=updated&direction=asc&since={since}&per_page=100&page={page}"
        )
        batch.extend(item for item in rows if "pull_request" not in item)
        if len(rows) < 100:
            return batch
    raise APIError(409)


def reopen(uid, number):
    path = f"/issues/{int(number)}"
    item = call(path)
    if (
        "pull_request" in item
        or marker(uid) not in (item.get("body") or "")
        or item.get("locked")
    ):
        raise APIError(403)
    if item["state"] == "closed":
        call(path, {"state": "open"}, "PATCH")
