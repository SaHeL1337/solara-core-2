# Solara server operations

This folder contains deployment-specific examples for Solara. Commands that refer to `ops/` assume this directory sits inside the game checkout. Review the host paths, domain, interface, service names and schedules before reusing them elsewhere. The local `.gitignore` lists the files intended for version control. Review new sources before adding them to that list. Keep credentials, private keys, backups and incident records outside this directory.

See [verified release deployment](DEPLOY.md) for the disabled-by-default timer, separate activation checklist and rollback procedure. After the [one-time upgrade](DEPLOY.md#one-time-upgrade-from-the-original-controller), reviewed controller, monitor, reporting, patch notes and compatible schema additions ship through the same verified release as the game.

The installed services run on Ubuntu under systemd. The project lives in `/root/solara-core`. Keep that directory and the Docker socket writable only by trusted administrators. SSH requires a public key. SSH forwarding still works for pgAdmin.

The [Discord ticket service](tickets/README.md) runs independently of the game. Players file private reports. Only moderators can publish a separate summary to the existing GitHub tracker.

## Adding the optional Hetzner firewall

Use the [Hetzner Cloud firewall guide](https://docs.hetzner.com/cloud/firewalls/getting-started/creating-a-firewall/). In the project that owns the server, open **Firewalls**, create a firewall named `solara-web`, and add these inbound rules before attaching it.

| Protocol | Port | Sources |
| --- | --- | --- |
| TCP | 22 | Your stable administrative IPv4 address with /32 and IPv6 with /128. For a changing address, allow any IPv4 and IPv6 and keep key-only SSH. |
| TCP | 80 | Any IPv4 and IPv6, for ACME certificate renewal and redirects |
| TCP | 443 | Any IPv4 and IPv6 |
| ICMP | — | Any IPv4 and IPv6, for network diagnostics and path MTU discovery |

Leave outbound rules empty to allow outbound connections. Omit all other inbound ports. Select the Solara server under **Apply to**. Keep the current SSH session open, check the Hetzner console is accessible, then attach the firewall. Verify a second SSH login from your workstation and open the game before closing the original session. If the second login fails, correct the source addresses in Hetzner Console.

The host already filters inbound and forwarded public traffic on `eth0` with `inet solara`. The forward rule checks the original public port before Docker address translation. On a replacement server, confirm the public interface first. Never flush the entire nftables ruleset on the Docker host. To update the active policy, validate the file with `nft -c -f ops/solara.nft`, install it in `/etc/solara` and reload `solara-firewall.service`. SSH settings are in `/etc/ssh/sshd_config.d/00-solara-keys.conf`. Validate any change with `sshd -t` and verify the effective settings with `sshd -T` before reloading SSH.

## Boot and recovery

Docker and containerd start at boot. Leave the game running for a planned reboot. Docker restarts existing services using their [restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/). A manual stop persists across reboots for services using `unless-stopped`. The pgAdmin container uses `always`. Removing containers with `docker compose down` requires a subsequent `docker compose up`.

The game worker, bot worker and API wait for a successful PostgreSQL query on startup. They retry after 1, 2, 4 and 8 seconds, then every 15 seconds. Docker restarts crashed processes. The monitor flags unhealthy services for investigation. It does not reboot the host or interrupt a slow database job.

For a planned OS restart, take a fresh backup first. After reconnecting, check the services and the website. If the stack was intentionally stopped or removed, bring it back with `docker compose up -d --wait --no-build --pull never` from the project directory using the existing local images. No recurring reboot is scheduled.

```bash
docker compose ps
curl -fsS https://solara-core.de/api/health
systemctl start solara-monitor.service
cat /var/lib/solara-monitor/notice
```

## Disk space during development

The daily image cleanup runs at 04:00 UTC. New development tags should use `solara-core-frontend:dev-NAME` or the corresponding backend, worker, bots, api or nginx repository. To protect a build, add a separate tag such as `keep-NAME`. Use the default Compose build for normal deployment. Avoid accumulating named feature tags outside this convention.

The cleanup keeps images referenced by running or stopped containers, unknown and protected tags including `latest`, and the two newest previous development images in each managed repository. It also keeps the two newest untagged builds per Solara component. Older eligible builds must be at least one day old. Unclassified dangling images retain the 30-day policy. The cleanup does not prune volumes, containers, backups or incident archives. Actual space reclaimed depends on shared layers.

Each container rotates three 10 MB log files with compression. The host journal has a 1 GB limit and a 4 GB free-space target. Check capacity before large builds. If space is tight, preview the eligible images and check the biggest consumers before building.

```bash
df -h /
docker system df
journalctl --disk-usage
/usr/local/sbin/solara-image-cleanup
journalctl -u solara-image-cleanup --since yesterday
python3 -B ops/test_cleanup.py
```

## Health and alerts

See [private Discord operator alerts](ALERTS.md) for optional mobile notifications, installation and testing.

The monitor runs every minute. It checks the public website and health endpoint, container status and restarts, recent gateway errors, both worker heartbeats, disk, CPU, memory, firewall, backups and maintenance timers. It logs changes to the system journal. Active alerts appear on interactive SSH login. Restart notices last 24 hours. An absent or stale monitor notice triggers a warning at login. Local notices cannot report an outage while the whole server is offline.

- CPU at least 35% for ten minutes, based on host CPU samples.
- Available memory below 10% for five minutes.
- Disk warning at 80% used or 6 GiB free, critical at 95% used or 2 GiB free, and a separate alert when at most 15% of inodes remain.
- Disabled Docker startup, inactive maintenance timers or a failed cleanup job.
- A verified backup older than 26 hours, recent 502 responses or a missing or unhealthy service.
- A worker that cannot finish its regular tick stops refreshing its temporary heartbeat. Docker marks it unhealthy after two stale checks. Investigate before restarting it.

```bash
docker compose ps
systemctl list-timers 'solara-*'
journalctl -u solara-monitor --since today
cat /var/lib/solara-monitor/notice
cat /var/lib/solara-monitor/updates
python3 -B ops/test_monitor.py
```

Nginx limits API traffic per peer to 25 requests per second with a burst of 75 and 40 simultaneous requests. Map object listings, fleet dispatches and bulk empire operations also have a 5 per second limit with a burst of 20. HTTP 429 indicates a limit was reached. The proxy trusts the socket peer. Revisit this before adding another proxy or CDN.

## Backups

At 02:15 UTC daily, the backup service writes a private PostgreSQL custom archive. It reads the full archive with `pg_restore` before publishing it. It retains 14 days of scheduled archives. Manual backups have separate names. These files are on this server and do not protect against disk loss. Keep an encrypted, independently stored copy before relying on them for disaster recovery.

```bash
systemctl start solara-backup.service
journalctl -u solara-backup --since today
ls -lh data/backups
```

Test restores in a new, empty, isolated PostgreSQL 15 database. Use `pg_restore --exit-on-error --no-owner --no-acl` with the selected archive and a disposable destination. Check counts for players, planets and queued jobs before planning any recovery. Never point automated game tests at the live database. Their setup removes existing game records.

## Updates

Ubuntu applies security patches daily. Check `/var/run/reboot-required` and schedule a maintenance restart if needed. The weekly Sunday image check compares platform-specific image metadata against local builds and live containers. It downloads no new layers and never deploys changes. A different digest is a review prompt. Check the release notes before changing a database or administration image, especially across major versions.

For a reviewed app or Nginx update, build from the intended working tree and take a fresh backup before replacing containers. Use only the services you intend to change. Check the application after deployment.

On the playtest host, stage a short player-facing summary before deploying with the `stage_patch_notes` Discord MCP tool or `solara-discord note "Player-facing summary"`. The next healthy game image rollout within two hours publishes that draft to **#patch-notes**. Leave out player data, credentials and internal logs. The notifier runs separately from the game and sends a generic update if no draft is available. It combines closely spaced image changes, waits for two healthy observations and checks the public site and API. Restarts on unchanged images do not trigger announcements.

Use `solara-discord status` for the connection and draft state, `solara-discord check` for a read-only health check and `journalctl -u solara-discord.service` for delivery errors. The connector, its systemd timer and its private settings are local to the host.

```bash
docker compose build --pull backend worker frontend nginx
systemctl start solara-backup.service
docker compose up -d --wait --no-build --pull never backend worker frontend nginx
curl -fsS -o /dev/null https://solara-core.de/
curl -fsS https://solara-core.de/api/health
systemctl start solara-images.service solara-monitor.service
```

For PostgreSQL, Certbot or pgAdmin, review the target release first, back up persistent data, retain the previous image and test on a restored copy. Pull the approved service with `docker compose pull SERVICE` and deploy with `docker compose up -d --wait --no-deps SERVICE`. Plan for brief downtime. Keep PostgreSQL on major version 15 until a migration is planned.

## Updating the local jobs

Run these commands from the repository root as the host administrator. They update local jobs only. The SSH and firewall settings are managed separately to protect remote access.

```bash
install -m 755 ops/backup /usr/local/sbin/solara-backup
install -m 755 ops/cleanup.py /usr/local/sbin/solara-image-cleanup
install -m 755 ops/monitor.py /usr/local/sbin/solara-monitor
install -m 755 ops/images.py /usr/local/sbin/solara-images
install -m 755 ops/login-notices /etc/update-motd.d/96-solara
install -m 644 ops/systemd/solara-{backup,monitor,images,image-cleanup}.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now solara-{backup,monitor,images,image-cleanup}.timer
```

The installed journal policy lives in `/etc/systemd/journald.conf.d/60-solara.conf` and is tracked in `ops/systemd/solara-journal.conf`. Lowering the journal cap can expire older logs. Export any needed incident records before changing it.

## Cloud-init on the Ubuntu 24.04 host

A locally installed Python dependency conflicts with the distribution's cloud-init schema validator. The host uses `ops/systemd/cloud-init-python.conf` as `90-distribution-python.conf` in the service drop-in directories for `cloud-init-local`, `cloud-init`, `cloud-config` and `cloud-final`. These boot stages use the distribution packages. Interactive Python tools keep their local packages.

Check the effective mount policy and validate the system configuration in a transient unit without rerunning boot stages.

```bash
systemctl show -p InaccessiblePaths cloud-init-local cloud-init cloud-config cloud-final
systemd-run --quiet --wait --collect --pipe -p 'InaccessiblePaths=-/usr/local/lib/python3.12/dist-packages' /usr/bin/cloud-init schema --system
```

Recheck the interpreter path and unit names on distribution upgrades. Once the unisolated schema check works, remove only those four drop-ins and run `systemctl daemon-reload`. Verify `cloud-init status --long` after the next planned boot.

For hosts using the verified release controller, follow the [manual public-notes adapter upgrade](DEPLOY.md#manual-upgrade-for-public-notes-and-discord) before activating versioned announcements. Stage one approved summary for all changes shipping together. The game and Discord use the same snapshot, including for backend-only updates.
