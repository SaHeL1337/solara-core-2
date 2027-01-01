"""One private Discord thread per bug. Only moderators can submit a public summary."""

import asyncio
import datetime
import hashlib
import json
import os
import re
import secrets
import sqlite3
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / "lib"), str(HERE)]
import discord
import github as gh
from discord.ext import tasks

SERVICE_ERRORS = (
    gh.APIError,
    discord.DiscordException,
    sqlite3.Error,
    OSError,
    ValueError,
    KeyError,
    TypeError,
    IndexError,
    AttributeError,
)

PANEL = """**Found a bug?**

Choose **Report a bug** to start a private conversation with the team. Other players cannot see it. Use **My reports** to find your threads and check progress.

A moderator may publish a separate summary on GitHub. Your form, screenshots and replies stay in this thread. Never share login details."""
PRIVATE = "Private report · The team can follow up here. Only moderators can publish a separate summary."
TOPIC = "Private bug reports. Use the buttons below to report a bug or check progress."
COMMAND = {
    "type": 1,
    "name": "review-bug",
    "description": "Review this private report and prepare a public issue or reopen its linked issue.",
    "default_member_permissions": str(discord.Permissions(manage_threads=True).value),
}
DENIED = (
    "Only moderators with Manage Threads can review a report in its private thread."
)
SENSITIVE = re.compile(
    r"@|https?[:/]|www\.|discord\.gg|github_pat_|gh[pousr]_|\b\d{12,}\b|\b(?:token|secret|password|credential|exploit|security|vulnerabilit\w*|cheat|hack|dupe|duplication|bypass|cookie|session id|api key|private key)\b|[A-Za-z0-9_=-]{45,}|\b(?:\d{1,3}\.){3}\d{1,3}\b|[\x00-\x08\x0b-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]",
    re.IGNORECASE,
)


def shareable(title, body):
    return not SENSITIVE.search(title + "\n" + body) and not re.search(
        r"[#<>\[\]\\`*~]|\n", title
    )


def fingerprint(title, body):
    return hashlib.sha256(
        " ".join((title + " " + body).casefold().split()).encode()
    ).hexdigest()


def log_error(where, err):
    # No player input, URLs, credentials or response bodies in journald.
    print(where, type(err).__name__, getattr(err, "status", ""))


def view(*buttons):
    v = discord.ui.View(timeout=None)
    for name, id, style in buttons:
        v.add_item(discord.ui.Button(label=name, custom_id="solara:" + id, style=style))
    return v


PRIMARY = discord.ButtonStyle.primary
SECOND = discord.ButtonStyle.secondary


def panel():
    return view(("Report a bug", "new", PRIMARY), ("My reports", "list", SECOND))


def bind(db):
    db.row_factory = sqlite3.Row
    db.executescript("""
    CREATE TABLE IF NOT EXISTS reports (
        thread INTEGER PRIMARY KEY, reporter INTEGER NOT NULL, uid TEXT UNIQUE NOT NULL,
        created INTEGER NOT NULL, fingerprint TEXT NOT NULL, preview INTEGER,
        state TEXT NOT NULL DEFAULT 'Under review', issue INTEGER UNIQUE, attempts INTEGER DEFAULT 0,
        next_try INTEGER DEFAULT 0, reopened INTEGER DEFAULT 0, notice TEXT
    );
    CREATE INDEX IF NOT EXISTS by_reporter ON reports(reporter,created);
    CREATE TABLE IF NOT EXISTS sync (id INTEGER PRIMARY KEY, since INTEGER);
    INSERT OR IGNORE INTO sync VALUES (1,0);
    """)
    # Ignore all legacy player approvals, including jobs awaiting a retry.
    columns = {r["name"] for r in db.execute("PRAGMA table_info(reports)")}
    for name, kind in (
        ("approved_by", "INTEGER"),
        ("public_title", "TEXT"),
        ("public_body", "TEXT"),
    ):
        if name not in columns:
            db.execute(f"ALTER TABLE reports ADD COLUMN {name} {kind}")
    db.execute("""UPDATE reports SET state=CASE
                     WHEN state='Reopening' THEN 'Closed'
                     WHEN attempts>0 THEN 'Check GitHub'
                     ELSE 'Under review' END
                  WHERE approved_by IS NULL AND state IN ('Draft','Queued','Reopening')""")
    return db


def permitted(db, uid, digest):
    now = time.time()
    existing = db.execute(
        "SELECT thread FROM reports WHERE reporter=? AND fingerprint=? AND state!='Closed' LIMIT 1",
        (uid, digest),
    ).fetchone()
    if existing:
        return f"You already reported this in <#{existing['thread']}>."
    count, latest = db.execute(
        "SELECT count(*),max(created) FROM reports WHERE reporter=? AND created>?",
        (uid, now - 3600),
    ).fetchone()
    if count >= 5 or (latest and now - latest < 60):
        return "Please wait before reporting again. You can add details to an existing report."
    if (
        db.execute(
            "SELECT count(*) FROM reports WHERE created>?", (now - 3600,)
        ).fetchone()[0]
        >= 60
    ):
        return "The report queue is busy. Please try again later."
    return None


class Form(discord.ui.Modal, title="Report a bug"):
    summary = discord.ui.TextInput(
        label="Short title",
        max_length=85,
        min_length=4,
        placeholder="My returning Miners lost their cargo",
    )
    what = discord.ui.TextInput(
        label="What happened? What did you expect?",
        style=discord.TextStyle.paragraph,
        max_length=800,
        min_length=8,
        placeholder="Leave out private details. Add screenshots in the thread.",
    )
    steps = discord.ui.TextInput(
        label="Steps to reproduce, device or time (optional)",
        style=discord.TextStyle.paragraph,
        max_length=500,
        required=False,
    )

    async def on_submit(self, i):
        if i.guild_id != bot.guild_id or i.channel_id != bot.hub:
            return
        await i.response.defer(ephemeral=True, thinking=True)
        title = self.summary.value.strip()
        body = self.what.value.strip()
        if not title or not body:
            return await i.followup.send(
                "Please include a title and description.", ephemeral=True
            )
        if self.steps.value.strip():
            body += "\n\nSteps and context\n" + self.steps.value.strip()
        async with bot.lock:
            reply = await bot.open_report(i.channel, i.user, title, body)
        await i.followup.send(reply, ephemeral=True)

    async def on_error(self, i, error):
        log_error("submit", error)
        await failed(i)


async def failed(i):
    text = "This action could not finish. Check My reports before retrying or contact a moderator."
    if i.response.is_done():
        await i.followup.send(text, ephemeral=True)
    else:
        await i.response.send_message(text, ephemeral=True)


class Approval(discord.ui.View):
    """Short-lived moderator-only preview. Restarting discards unconfirmed drafts."""

    def __init__(self, client, interaction, issue=None, title=None, body=None):
        super().__init__(timeout=300)
        self.client = client
        self.moderator = interaction.user.id
        self.thread = interaction.channel_id
        self.issue = issue
        self.summary = (title, body)
        self.confirm.label = "Reopen on GitHub" if issue else "Publish on GitHub"

    @discord.ui.button(label="Confirm", style=PRIMARY)
    async def confirm(self, i, button):
        result = self.client.approve(i, self)
        if result == DENIED:
            return await i.response.send_message(result, ephemeral=True)
        self.stop()
        await i.response.edit_message(content=result, embed=None, view=None)


class Summary(discord.ui.Modal, title="Prepare a public GitHub issue"):
    summary = discord.ui.TextInput(
        label="Public issue title", min_length=4, max_length=85
    )
    details = discord.ui.TextInput(
        label="Public summary and steps",
        placeholder="Use your own words. Omit player names, private details and exploits.",
        style=discord.TextStyle.paragraph,
        min_length=8,
        max_length=1400,
    )

    def __init__(self, client, i):
        super().__init__(timeout=600)
        self.client = client
        self.thread = i.channel_id
        self.moderator = i.user.id

    async def on_submit(self, i):
        if (
            not self.client.can_review(i)
            or self.thread != i.channel_id
            or self.moderator != i.user.id
        ):
            return await i.response.send_message(DENIED, ephemeral=True)
        title = self.summary.value.strip()
        body = self.details.value.strip()
        if not title or not body or not shareable(title, body):
            return await i.response.send_message(
                "This summary may contain sensitive details. Keep it private or run /review-bug with a sanitized description.",
                ephemeral=True,
            )
        await i.response.send_message(
            "Anyone can read the following summary on GitHub. Check it before publishing.",
            embed=discord.Embed(
                title="[Playtest] " + title,
                description=discord.utils.escape_markdown(body),
            ),
            view=Approval(self.client, i, title=title, body=body),
            ephemeral=True,
        )

    async def on_error(self, i, error):
        log_error("review", error)
        await failed(i)


class TicketBot(discord.Client):
    def __init__(self, auth, layout, db):
        super().__init__(
            intents=discord.Intents(guilds=True),
            allowed_mentions=discord.AllowedMentions.none(),
            max_messages=None,
        )
        if auth["guild"] != layout["guild"]:
            raise ValueError("Wrong server")
        self.guild_id = int(layout["guild"])
        self.hub = int(layout["channels"]["bug-reports"])
        self.panel_id = int(layout["posted"]["bug-reports"])
        self.bot_id = int(auth["bot"])
        self.lock = asyncio.Lock()
        self.db = db
        self.last_sync = 0
        self.next_publish = 0

    async def setup_hook(self):
        # Upsert just this command, preserving any other integrations.
        commands = await self.http.get_guild_commands(
            self.application_id, self.guild_id
        )
        if not any(all(c.get(k) == v for k, v in COMMAND.items()) for c in commands):
            await self.http.upsert_guild_command(
                self.application_id, self.guild_id, COMMAND
            )
        self.queue.start()

    async def on_error(self, event, *args, **kwargs):
        log_error(event, sys.exc_info()[1])

    async def on_ready(self):
        if self.user.id != self.bot_id:
            return await self.close()
        channel = await self.fetch_channel(self.hub)
        if channel.guild.id != self.guild_id:
            raise ValueError("Wrong server")
        msg = await channel.fetch_message(self.panel_id)
        if msg.author.id != self.bot_id:
            raise ValueError("Unexpected panel author")
        everyone = channel.guild.default_role
        user = channel.guild.me
        bot_perms = channel.overwrites_for(user)
        bot_perms.send_messages = True
        bot_perms.create_private_threads = True
        bot_perms.send_messages_in_threads = True
        if channel.overwrites_for(user) != bot_perms:
            await channel.set_permissions(user, overwrite=bot_perms)
        public = channel.overwrites_for(everyone)
        public.send_messages = False
        public.create_public_threads = False
        public.create_private_threads = False
        public.send_messages_in_threads = True
        if channel.overwrites_for(everyone) != public:
            await channel.set_permissions(everyone, overwrite=public)
        if msg.content != PANEL or not msg.components:
            await msg.edit(content=PANEL, view=panel())
        if channel.topic != TOPIC:
            await channel.edit(topic=TOPIC)
        # Strip old player controls while preserving the original private embed.
        for row in self.db.execute(
            "SELECT * FROM reports WHERE preview IS NOT NULL AND approved_by IS NULL"
        ):
            try:
                thread = await self.thread_for(row)
                old = await thread.fetch_message(row["preview"])
                if old.author.id == self.bot_id and old.components:
                    await old.edit(content=PRIVATE, view=None)
                self.db.execute(
                    "UPDATE reports SET preview=NULL WHERE thread=?", (row["thread"],)
                )
            except SERVICE_ERRORS as e:
                log_error("legacy controls", e)
        print("Ticket panel ready.")
        try:
            visibility = await asyncio.to_thread(gh.check)
            print("GitHub repository verified.", visibility)
        except SERVICE_ERRORS as e:
            log_error("GitHub connection check", e)

    async def open_report(self, channel, user, title, body):
        key = fingerprint(title, body)
        blocked = permitted(self.db, user.id, key)
        if blocked:
            return blocked
        uid = secrets.token_hex(12)
        thread = await channel.create_thread(
            name="Report " + uid[:8].upper(),
            type=discord.ChannelType.private_thread,
            invitable=False,
            auto_archive_duration=1440,
        )
        if not thread.is_private() or thread.invitable:
            raise ValueError("Private thread required")
        self.db.execute(
            "INSERT INTO reports(thread,reporter,created,uid,fingerprint,state) VALUES(?,?,?,?,?,'Under review')",
            (thread.id, user.id, int(time.time()), uid, key),
        )
        preview = discord.Embed(title=title, description=body, colour=0xF08C45)
        preview.set_footer(
            text="Add cropped screenshots and follow-up details here in the thread."
        )
        await thread.send(PRIVATE, embed=preview)
        await thread.add_user(user)
        return f"Report saved. Open {thread.mention} to review it or add a screenshot."

    async def on_interaction(self, i):
        if (
            i.type == discord.InteractionType.application_command
            and i.data.get("name") == COMMAND["name"]
        ):
            return await self.review(i)
        if (
            i.type != discord.InteractionType.component
            or i.guild_id != self.guild_id
            or not i.message
            or i.message.author.id != self.bot_id
        ):
            return
        action = i.data.get("custom_id", "")
        if not action.startswith("solara:"):
            return
        action = action[7:]
        try:
            if i.channel_id == self.hub and i.message.id == self.panel_id:
                if action == "new":
                    return await i.response.send_modal(Form())
                if action == "list":
                    rows = self.db.execute(
                        "SELECT thread,state,issue FROM reports WHERE reporter=? ORDER BY created DESC LIMIT 12",
                        (i.user.id,),
                    )
                    lines = [
                        f"<#{r['thread']}> · {r['state']}"
                        + (
                            f" · [GitHub #{r['issue']}]({gh.WEB}/issues/{r['issue']})"
                            if r["issue"]
                            else ""
                        )
                        for r in rows
                    ]
                    return await i.response.send_message(
                        "\n".join(lines) or "You haven’t filed any reports yet.",
                        ephemeral=True,
                    )
                return
            # Cached pre-migration buttons can only return an explanation.
            await i.response.send_message(
                "Report actions have moved to moderator review.", ephemeral=True
            )
        except SERVICE_ERRORS as e:
            log_error("button", e)
            await failed(i)

    def can_review(self, i):
        return (
            i.guild_id == self.guild_id
            and not i.user.bot
            and (i.permissions.manage_threads or i.permissions.administrator)
            and isinstance(i.channel, discord.Thread)
            and i.channel.is_private()
            and i.channel.parent_id == self.hub
        )

    async def review(self, i):
        if not self.can_review(i):
            return await i.response.send_message(DENIED, ephemeral=True)
        row = self.db.execute(
            "SELECT * FROM reports WHERE thread=?", (i.channel_id,)
        ).fetchone()
        if row and row["state"] == "Under review" and not row["issue"]:
            return await i.response.send_modal(Summary(self, i))
        if row and row["state"] == "Closed" and row["issue"]:
            return await i.response.send_message(
                f"Reopen [issue #{row['issue']}]({gh.WEB}/issues/{row['issue']})?",
                view=Approval(self, i, issue=row["issue"]),
                ephemeral=True,
            )
        status = row["state"] if row else "No report in this thread"
        await i.response.send_message(
            f"{status}. No GitHub action available.", ephemeral=True
        )

    def approve(self, i, approval):
        # Recheck Discord's effective permissions at confirmation, including
        # channel overrides and role changes while the modal was open.
        if (
            not self.can_review(i)
            or i.user.id != approval.moderator
            or i.channel_id != approval.thread
        ):
            return DENIED
        if not gh.KEY.exists() or not gh.KEY.stat().st_size:
            return "GitHub is unavailable. The report stays private."
        if approval.issue:
            result = self.db.execute(
                """UPDATE reports SET state='Reopening',approved_by=?,attempts=0,next_try=0,notice=NULL
                 WHERE thread=? AND issue=? AND state='Closed'""",
                (i.user.id, i.channel_id, approval.issue),
            )
        else:
            title, body = approval.summary
            if not title or not body or not shareable(title, body):
                return "Check the summary for sensitive details."
            result = self.db.execute(
                """UPDATE reports SET state='Queued',approved_by=?,public_title=?,public_body=?,next_try=0
                 WHERE thread=? AND issue IS NULL AND state='Under review' AND attempts=0""",
                (i.user.id, title, body, i.channel_id),
            )
        return (
            "Queued for GitHub."
            if result.rowcount
            else "This report has already been processed."
        )

    async def thread_for(self, row):
        ch = await self.fetch_channel(row["thread"])
        if (
            not isinstance(ch, discord.Thread)
            or not ch.is_private()
            or ch.guild.id != self.guild_id
            or ch.parent_id != self.hub
        ):
            raise ValueError("Invalid thread")
        return ch

    async def publish(self, row):
        await self.thread_for(row)
        title, body = row["public_title"], row["public_body"]
        if (
            not row["approved_by"]
            or not title
            or not body
            or not shareable(title, body)
        ):
            raise ValueError("Missing moderator approval")
        self.db.execute(
            "UPDATE reports SET attempts=attempts+1 WHERE thread=?", (row["thread"],)
        )
        return await asyncio.to_thread(
            gh.create, row["uid"], title, body, row["attempts"] > 0
        )

    async def sync(self, now):
        since = self.db.execute("SELECT since FROM sync").fetchone()[0]
        oldest = self.db.execute(
            "SELECT min(created) FROM reports WHERE issue IS NOT NULL"
        ).fetchone()[0]
        if oldest is not None:
            # Start at the first linked report. Overlap for GitHub indexing
            # delays and only notify on actual changes to the saved state.
            start = datetime.datetime.fromtimestamp(
                max(since, oldest) - 3600, datetime.UTC
            ).strftime("%Y-%m-%dT%H:%M:%SZ")
            for item in await asyncio.to_thread(gh.changed, start):
                row = self.db.execute(
                    "SELECT * FROM reports WHERE issue=?", (item["number"],)
                ).fetchone()
                if not row or row["state"] == "Reopening":
                    continue
                state = gh.issue_state(item)
                if state != row["state"]:
                    self.db.execute(
                        "UPDATE reports SET state=?,notice=?,next_try=0 WHERE thread=?",
                        (state, state, row["thread"]),
                    )
        self.db.execute("UPDATE sync SET since=?", (now,))

    async def deliver(self, row):
        db = self.db
        if row["notice"]:
            ch = await self.thread_for(row)
            status = row["notice"]
            text = f"**{status}** · [GitHub #{row['issue']}]({gh.WEB}/issues/{row['issue']})"
            if status == "Closed":
                text += "\nStill seeing this? Add details here for the moderators."
            await ch.send(text)
            db.execute(
                "UPDATE reports SET notice=NULL,next_try=0 WHERE thread=?",
                (row["thread"],),
            )
        elif not row["approved_by"]:
            raise ValueError("Missing moderator approval")
        elif row["state"] == "Queued":
            number = await self.publish(row)
            if row["attempts"]:
                db.execute("UPDATE sync SET since=min(since,?)", (row["created"],))
            db.execute(
                "UPDATE reports SET issue=?,public_title=NULL,public_body=NULL,state='Open',notice='Reported',next_try=0 WHERE thread=?",
                (number, row["thread"]),
            )
        elif row["state"] == "Reopening":
            await asyncio.to_thread(gh.reopen, row["uid"], row["issue"])
            db.execute(
                "UPDATE reports SET state='Open',notice='Reopened',next_try=0 WHERE thread=?",
                (row["thread"],),
            )

    @tasks.loop(seconds=3)
    async def queue(self):
        if not self.is_ready():
            return
        now = int(time.time())
        try:
            if now - self.last_sync >= 120:
                self.last_sync = now
                try:
                    await self.sync(now)
                except SERVICE_ERRORS as e:
                    log_error("sync", e)
            async with self.lock:
                row = self.db.execute(
                    """SELECT * FROM reports WHERE next_try<=?
                    AND (notice IS NOT NULL OR (approved_by IS NOT NULL AND state IN ('Queued','Reopening') AND ? >= ?))
                    ORDER BY notice IS NULL,created LIMIT 1""",
                    (now, now, self.next_publish),
                ).fetchone()
                if not row:
                    return
                if not row["notice"]:
                    self.next_publish = now + 10
                try:
                    await self.deliver(row)
                except SERVICE_ERRORS as e:
                    log_error("delivery", e)
                    delay = min(3600, 60 * 2 ** min(6, row["attempts"]))
                    self.db.execute(
                        "UPDATE reports SET next_try=? WHERE thread=?",
                        (now + delay, row["thread"]),
                    )
                    if row["state"] == "Queued" and row["attempts"] == 2:
                        ch = await self.thread_for(row)
                        await ch.send(
                            "GitHub hasn't confirmed submission. The team can still read your report here. Please don't submit again while we check."
                        )
        except SERVICE_ERRORS as e:
            log_error("queue", e)


def start():
    global bot
    auth = json.loads((gh.STATE / "connection.json").read_text())
    layout = json.loads((gh.STATE / "layout.json").read_text())
    db = bind(
        sqlite3.connect(
            Path(os.environ["STATE_DIRECTORY"]) / "tickets.sqlite", isolation_level=None
        )
    )
    bot = TicketBot(auth, layout, db)
    bot.run(auth["token"], log_handler=None)


if __name__ == "__main__":
    start()
