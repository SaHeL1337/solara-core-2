# Private operator alerts

An optional host timer sends incident summaries to the owner's private Discord
channel. It reads the [monitor](README.md#health-and-alerts) and [deployment
observer](DEPLOY.md) snapshots. It never calls Docker, locks a deployment or
changes the public patch notes. Keep an external check such as UptimeRobot for
host, network and notifier outages. SSH notices and the journal still work
without Discord.

## Set up the destination

1. In the Discord developer portal create a **dedicated** bot. Leave privileged
   intents off and invite it to the intended guild with the bot scope and zero
   requested permissions. Give it no additional roles. Keep the existing public
   announcement bot and its credentials separate.
2. As the server owner create a standalone guild text channel named
   `server-alerts`. Deny **View Channel** to `@everyone`. Add one member override
   for the bot itself allowing exactly **View Channel** and **Send Messages**.
   Remove every other override except an optional owner member override. Server
   owners and administrators bypass channel restrictions. Review who has
   Administrator and confirm an ordinary member cannot see the channel, including
   through a direct link, before enabling alerts.
3. Enable Discord Developer Mode. Copy the server, channel, server owner user and
   bot user IDs. On the owner's phone enable Discord notifications at OS level,
   unmute the server and set this channel's notification override to **All
   Messages**. Alerts never ping users or roles.
4. The sender checks the bot, owner, server, name, channel type and permission
   overrides before each post. If verification fails it defers delivery without
   switching channels. Keep the channel private throughout its life. A later
   permission change can expose old posts. See [Discord permissions](https://docs.discord.com/developers/topics/permissions).

## Install once on a reviewed host

These host files require [manual fingerprint review](DEPLOY.md). Use a trusted
checkout and a root shell after authorization. Confirm the deployment,
release-status and monitor timers are running first. Keep both configuration
files outside the game, images, Git and Discord. Never paste the token into
a command, chat or environment variable.

```sh
umask 077
install -d -m700 /etc/solara-alerts /opt/solara-alerts /var/lib/solara-alerts
install -m600 ops/alerts.py /opt/solara-alerts/
install -m644 ops/systemd/solara-alerts.service ops/systemd/solara-alerts.timer /etc/systemd/system/
systemctl daemon-reload
systemd-ask-password 'Private alert bot token' > /etc/solara-alerts/token
```

Create `/etc/solara-alerts/channel.json` with mode 0600. Replace the placeholders
with the four numeric IDs as strings.

```json
{"guild":"SERVER_ID","channel":"CHANNEL_ID","owner":"OWNER_ID","bot":"BOT_ID","info":true}
```

Validate with a read-only check. Only after confirming the private audience,
optionally run the second command to send one fixed test message and verify
mobile delivery. Start the timer when ready.

```sh
CREDENTIALS_DIRECTORY=/etc/solara-alerts python3 -I -B /opt/solara-alerts/alerts.py --check
CREDENTIALS_DIRECTORY=/etc/solara-alerts python3 -I -B /opt/solara-alerts/alerts.py --test
systemctl enable --now solara-alerts.timer
journalctl -u solara-alerts.service
```

## Operating notes

- The first observation baselines the current build. Future confirmed game
  switches include a GitHub run link. Controller-only changes, interrupted
  switches and rollback do not generate a rollout announcement. Set `info` to
  `false` to mute successful rollouts from the next tick.
- A release that stops progressing for 15 minutes, stale observers, failed
  main runs, holds, failed deployments and rollbacks have distinct messages.
  During planned maintenance, run `touch /var/lib/solara-alerts/maintenance`
  before pausing deployments. It quiets ordinary pause and paused observer
  warnings for 30 minutes. Real failures remain visible.
- The timer samples about once a minute. Brief service interruptions during a
  switch are ignored. Repeated restarts, persistent gateway errors, backup and
  maintenance failures, disk and inode pressure, sustained CPU and RAM load use
  existing monitor observations. Disk warns at 80% used or ≤6 GiB free and
  becomes critical at 95% or ≤2 GiB. Additional game incident codes are picked
  up automatically when the monitor exports them.
- Alerts group openings, escalations and resolutions. Delivery state in
  `/var/lib/solara-alerts` persists across restarts. On failure it retries the
  current summary with backoff, respecting Discord rate limits. Retries reuse a
  [message nonce](https://docs.discord.com/developers/resources/message#create-message)
  for matching events. Discord deduplicates recent nonces only, so a long outage
  after a lost acknowledgement can still cause a duplicate.
- Disable with `systemctl disable --now solara-alerts.timer`, stop any in-flight
  `solara-alerts.service` and revoke the bot token when retiring the integration.
  For offline verification use `python3 -B -m unittest discover -s ops -p test_alerts.py`.
  These tests use disposable state and mock all sends.
