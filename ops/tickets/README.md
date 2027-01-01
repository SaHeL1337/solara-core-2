# Discord bug reports

The Solara server uses a read-only **#bug-reports** channel. **Report a bug** opens a form. Each submission starts a non-invitable private thread. The reporter, bot, and moderators with Manage Threads can see it. **My reports** shows the reporter's twelve latest threads. Players can add screenshots in the thread.

## Moderator workflow

1. Open a private report from the thread browser in **#bug-reports**. Ask for details in that thread. The report stays in Discord unless a moderator prepares a separate summary.
2. Run `/review-bug` inside the report. The server owner, administrators and moderators with **Manage Threads** in that channel can use it. Keep this permission off ordinary player roles.
3. Write a public title and reproduction steps in your own words. Leave out names, credentials, screenshots and security issues. Review the private preview and click **Publish on GitHub** within five minutes. Dismiss the preview to leave the report unpublished.
4. Add the `in-progress` label to the linked issue to show progress in Discord. Closing or reopening the issue updates its thread, usually within two minutes. Closing an issue does not guarantee a fix has reached the live game.
5. If the problem persists, players can add details in Discord. A moderator can use `/review-bug` on a closed ticket and confirm **Reopen on GitHub**.

The bot checks effective permissions at each step. Only the same moderator can confirm their own preview in the original thread. The public issue contains the moderator's summary, a playtest prefix and an opaque correlation marker. The account behind the GitHub token appears as author. Preserve the marker for recovery. Player form text, Discord identities, follow-up messages and attachments are never copied automatically. GitHub comments are never mirrored into Discord.

## Operation

The service uses the Discord Gateway with the Guilds intent only. It needs no public listener. The bot needs View Channel, Read Message History, Send Messages, Embed Links, Manage Channels, Manage Roles, Create Public Threads, Create Private Threads and Send Messages in Threads to configure the panel and respond. Administrator is unnecessary. The bot's existing local setup supplies the server, channel and panel message IDs. Keep the starter message in place.

The host uses `/opt/solara-tickets` for the Python 3.12 sources and a separate `lib` directory for dependencies. The [systemd unit](../systemd/solara-tickets.service) supplies copies of the private connection settings and token to a dedicated dynamic user. Use `solara-github` in a private host terminal to replace the fine-grained GitHub token. Restrict it to this repository with Issues read and write. Restart the service after rotating the Discord credential. No tokens belong in Git, chat, logs or command arguments.

The service stores thread, reporter and approving moderator IDs, a fingerprint, an opaque marker, issue numbers and queue state in `/var/lib/solara-tickets/tickets.sqlite`. Protect that file separately from game data. The approved summary is stored only while awaiting delivery. Legacy drafts move to moderator review. Previously private reports stay private and uncertain submissions require manual checking. One player can open up to five reports per hour and one per minute. Repeating the same open report links back to the original.

Check `systemctl status solara-tickets` and `journalctl -u solara-tickets -n 25`. If a GitHub POST might have succeeded, subsequent attempts only look for an issue with the matching marker and author. GitHub lists can lag creation. If no match appears, check the tracker and credentials manually before filing anything again.

## Verify and update the installed service

From this directory on the configured host, install dependencies on first use or when the pinned version changes. Run the tests before updating. The tests use simulated Discord and GitHub calls.

```bash
install -d -m 755 /opt/solara-tickets
python3 -m pip install --target /opt/solara-tickets/lib --upgrade --only-binary=:all: -r requirements.txt
PYTHONPATH=/opt/solara-tickets/lib python3 -B -m unittest -v
install -m 644 tickets.py github.py /opt/solara-tickets/
install -m 644 ../systemd/solara-tickets.service /etc/systemd/system/
systemctl daemon-reload
systemctl restart solara-tickets
```
