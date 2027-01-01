import os
import sqlite3
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import github as gh
import tickets as t


class Cases(unittest.IsolatedAsyncioTestCase):
    def test_projected_credential_and_host_modes(self):
        with (
            patch.object(gh, "KEY") as key,
            patch.object(gh.http.client, "HTTPSConnection") as https,
        ):
            response = https.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = b"{}"
            key.stat.return_value.st_mode = 0o440
            key.read_text.return_value = "dummy"
            with patch.dict(os.environ, {}, clear=True):
                with self.assertRaises(gh.APIError):
                    gh.call()
                os.environ["CREDENTIALS_DIRECTORY"] = "/run/credentials/test"
                self.assertEqual(gh.call(), {})
                key.stat.return_value.st_mode = 0o444
                with self.assertRaises(gh.APIError):
                    gh.call()

    def setUp(self):
        self.db = t.bind(sqlite3.connect(":memory:", isolation_level=None))
        self.bot = t.TicketBot(
            {"guild": "1", "bot": "2"},
            {
                "guild": "1",
                "channels": {"bug-reports": "3"},
                "posted": {"bug-reports": "4"},
            },
            self.db,
        )
        self.thread = SimpleNamespace(
            id=5,
            mention="<#5>",
            parent_id=3,
            is_private=lambda: True,
            send=AsyncMock(),
            add_user=AsyncMock(),
            invitable=False,
        )
        self.hub = SimpleNamespace(create_thread=AsyncMock(return_value=self.thread))
        self.user = SimpleNamespace(id=123, bot=False)
        patch_key = patch.object(gh, "KEY")
        patch_key.start().stat.return_value.st_size = 5
        self.addCleanup(patch_key.stop)
        self.title = "Missing ship"
        self.body = "I sent seven miners and got six back."

    def tearDown(self):
        self.db.close()

    def row(self):
        return self.db.execute("SELECT * FROM reports").fetchone()

    async def report(self):
        self.thread.send.return_value = SimpleNamespace(id=8)
        await self.bot.open_report(self.hub, self.user, self.title, self.body)
        self.thread.add_user.assert_awaited_once_with(self.user)
        self.assertFalse(self.hub.create_thread.call_args.kwargs["invitable"])
        self.assertNotIn("view", self.thread.send.call_args.kwargs)
        preview = self.thread.send.call_args.kwargs["embed"]
        msg = SimpleNamespace(
            id=8, author=SimpleNamespace(id=2), embeds=[preview], edit=AsyncMock()
        )
        self.thread.fetch_message = AsyncMock(return_value=msg)
        self.bot.thread_for = AsyncMock(return_value=self.thread)
        return SimpleNamespace(
            guild_id=1,
            channel_id=5,
            user=self.user,
            channel=Mock(
                spec=t.discord.Thread, parent_id=3, is_private=Mock(return_value=True)
            ),
            message=msg,
            response=AsyncMock(),
            permissions=t.discord.Permissions.none(),
            type=t.discord.InteractionType.component,
        )

    async def test_default_private_duplicate_and_rate_limit(self):
        i = await self.report()
        self.assertEqual(self.row()["state"], "Under review")
        self.assertIn(
            "already", t.permitted(self.db, 123, t.fingerprint(self.title, self.body))
        )
        self.assertIn("wait", t.permitted(self.db, 123, "different"))
        self.assertIsNone(t.permitted(self.db, 124, "different"))
        for name in ("publish", "private", "reopen"):
            i.data = {"custom_id": "solara:" + name}
            await self.bot.on_interaction(i)
        self.assertEqual(self.row()["state"], "Under review")
        self.assertIsNone(self.row()["approved_by"])

    async def test_only_moderators_in_private_reports_can_review(self):
        i = await self.report()
        i.type = t.discord.InteractionType.application_command
        i.data = {"name": "review-bug"}
        await self.bot.on_interaction(i)
        i.response.send_message.assert_awaited_once_with(t.DENIED, ephemeral=True)
        i.response.send_modal.assert_not_awaited()
        i.user = SimpleNamespace(id=124, bot=False)
        i.permissions.manage_threads = True
        await self.bot.on_interaction(i)
        modal = i.response.send_modal.call_args.args[0]
        self.assertIsNone(modal.details.default)
        i.permissions.manage_threads = False
        await modal.on_submit(i)
        i.response.send_message.assert_awaited_with(t.DENIED, ephemeral=True)
        i.permissions.manage_threads = True
        i.channel.parent_id = 99
        self.assertFalse(self.bot.can_review(i))
        i.channel.parent_id = 3
        i.channel.is_private.return_value = False
        self.assertFalse(self.bot.can_review(i))

    async def test_moderator_form_never_copies_report_into_public_preview(self):
        i = await self.report()
        i.user = SimpleNamespace(id=222, bot=False)
        i.permissions.manage_threads = True
        await self.bot.review(i)
        modal = i.response.send_modal.call_args.args[0]
        self.assertFalse(modal.summary.value or modal.details.value)
        modal.summary._value = "Incorrect fleet return count"
        modal.details._value = "The fleet overview shows too few ships on return."
        await modal.on_submit(i)
        preview = i.response.send_message.call_args.kwargs
        self.assertTrue(preview["ephemeral"])
        self.assertNotIn(self.body, preview["embed"].description)
        self.assertEqual(self.row()["state"], "Under review")
        await preview["view"].confirm.callback(i)
        self.assertEqual(self.row()["state"], "Queued")
        self.assertEqual(self.row()["public_body"], modal.details.value)
        self.assertEqual(self.row()["approved_by"], 222)

    async def test_only_same_authorized_moderator_can_confirm(self):
        i = await self.report()
        i.user = SimpleNamespace(id=222, bot=False)
        i.permissions.manage_threads = True
        approval = t.Approval(self.bot, i, title="Issue", body="Description")
        i.permissions.manage_threads = False
        self.assertEqual(self.bot.approve(i, approval), t.DENIED)
        i.permissions.manage_threads = True
        i.user.id = 333
        self.assertEqual(self.bot.approve(i, approval), t.DENIED)
        i.user.id = 222
        i.guild_id = 2
        self.assertEqual(self.bot.approve(i, approval), t.DENIED)
        self.assertEqual(self.row()["state"], "Under review")

    async def test_migration_blocks_all_unapproved_writes(self):
        await self.report()
        for state, expected in [
            ("Draft", "Under review"),
            ("Queued", "Under review"),
            ("Reopening", "Closed"),
        ]:
            self.db.execute("UPDATE reports SET state=?", (state,))
            if state != "Draft":
                with self.assertRaises(ValueError):
                    await self.bot.deliver(self.row())
            t.bind(self.db)
            self.assertEqual(self.row()["state"], expected)
        self.db.execute("UPDATE reports SET state='Queued',attempts=1")
        t.bind(self.db)
        self.assertEqual(self.row()["state"], "Check GitHub")

    async def test_no_public_channel_fallback(self):
        self.thread.is_private = lambda: False
        with self.assertRaises(ValueError):
            await self.report()
        self.thread.send.assert_not_awaited()

    async def test_private_guard(self):
        for text in [
            "password",
            "user@example.org",
            "https://example.org",
            "token",
            "123456789012345678",
            "exploit",
            "security",
            "ghp_abc",
        ]:
            self.assertFalse(t.shareable("Something happened", text))

    async def test_explicit_queue_sync_reopen(self):
        i = await self.report()
        i.user = SimpleNamespace(id=222, bot=False)
        i.permissions.manage_threads = True
        approval = t.Approval(
            self.bot, i, title="Missing miners", body="A fleet returns below strength."
        )
        self.bot.approve(i, approval)
        self.assertIn("already", self.bot.approve(i, approval))
        self.assertEqual(self.row()["approved_by"], 222)
        self.assertEqual(self.row()["state"], "Queued")
        with patch.object(gh, "create", side_effect=[gh.APIError(0), 11]) as create:
            with self.assertRaises(gh.APIError):
                await self.bot.deliver(self.row())
            await self.bot.deliver(self.row())
            create.assert_called_with(
                self.row()["uid"],
                "Missing miners",
                "A fleet returns below strength.",
                True,
            )
        await self.bot.deliver(self.row())
        self.assertEqual(self.row()["issue"], 11)
        for state, labels, expected in [
            ("open", [{"name": "in-progress"}], "In progress"),
            ("closed", [], "Closed"),
        ]:
            with patch.object(
                gh,
                "changed",
                return_value=[
                    {"number": 10, "state": "closed"},
                    {"number": 11, "state": state, "labels": labels},
                ],
            ) as changes:
                await self.bot.sync(int(time.time()))
                self.assertNotIn("1970", changes.call_args.args[0])
                self.assertEqual(self.row()["state"], expected)
                await self.bot.deliver(self.row())
        self.assertIsNone(self.row()["public_body"])
        self.assertNotIn("view", self.thread.send.call_args.kwargs)
        await self.bot.review(i)
        reopen_view = i.response.send_message.call_args.kwargs["view"]
        i.permissions.manage_threads = False
        self.assertEqual(self.bot.approve(i, reopen_view), t.DENIED)
        i.permissions.manage_threads = True
        self.bot.approve(i, reopen_view)
        with patch.object(gh, "reopen") as reopen:
            await self.bot.deliver(self.row())
            reopen.assert_called_once_with(self.row()["uid"], 11)
        self.assertEqual(self.row()["state"], "Open")

    def test_recover_after_lost_post_response(self):
        with patch.object(
            gh,
            "call",
            side_effect=[
                {"id": gh.ID, "has_issues": True, "visibility": "public"},
                {"id": 7},
                [{"body": gh.marker("x"), "number": 11, "user": {"id": 7}}],
            ],
        ) as call:
            self.assertEqual(gh.create("x", "Test", "text", True), 11)
            self.assertEqual(call.call_count, 3)

    def test_stale_list_and_copied_marker_never_trigger_second_post(self):
        for rows in ([], [{"body": gh.marker("x"), "number": 13, "user": {"id": 9}}]):
            with patch.object(
                gh,
                "call",
                side_effect=[
                    {"id": gh.ID, "has_issues": True, "visibility": "public"},
                    {"id": 7},
                    rows,
                ],
            ) as call:
                with self.assertRaises(gh.APIError) as err:
                    gh.create("x", "Test", "text", True)
                self.assertEqual(err.exception.status, 409)
                self.assertEqual(call.call_count, 3)
                self.assertTrue(all(len(item.args) < 2 for item in call.call_args_list))

    def test_no_reopening_unrelated_issue(self):
        with patch.object(
            gh, "call", return_value={"body": "another report", "state": "closed"}
        ) as call:
            with self.assertRaises(gh.APIError):
                gh.reopen("x", 11)
            call.assert_called_once()


if __name__ == "__main__":
    unittest.main()
