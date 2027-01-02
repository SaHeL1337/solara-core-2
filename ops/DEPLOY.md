# Opt-in ARM64 game updates

Merging these files leaves deployment off. Installation and activation are separate operator actions. Only use this procedure on the production-style Linux host after testing recovery on a disposable project. Keep the existing manual procedure until the first dry run succeeds.

## Prepare a fixed host configuration

- Confirm the project is `solara-core`, Docker uses /var/lib/docker, and Compose v2 or newer supports the flags below. Check the existing scheduled backup, monitor and Discord timer. Ensure both workers write /tmp/last-tick every few seconds.
- Keep 2 GiB plus twice the current database size free on the Docker, state and backup filesystems. Before pulling, the controller also reserves the larger of 2 GiB or four times the combined size of unique ARM64 image layers in the registry. This estimates download and unpacking space, counting the shared backend once. For a 0.2 GiB database and up to 512 MiB of layers, allow 4.4 GiB before pulling. The controller checks actual space again before and after the backup, requiring 2.4 GiB in this example. If a check fails, the running services stay in place.
- Require public GHCR read access to all three packages. Install a recent GitHub CLI with `gh attestation verify --source-digest`. Configure a dedicated host-local read-only GitHub identity for public repository metadata, contents, Actions and attestations. Verify access under the service account (root). Never supply write credentials, a runner, inbound access or Discord credentials to the release. Use a clean root environment without Docker, Compose or GitHub host overrides.
- Review a trusted revision and install regular root-owned copies. Never symlink to a worktree or refresh the configuration from a downloaded release. Review docker-compose.yml for the existing database, network, proxy and runtime settings. Provision /etc/solara-deploy/.env and backend/.env there separately using host secret management with mode 0600. Keep the existing project name and database settings. Include the required Clerk variables. Never print expanded Compose configuration into logs.
- The notifier integration expects the existing root-owned solara-discord service, its tick command, and the lock and deploy.json in /root/.config/solara-discord. Confirm its live map contains the four application image IDs plus nginx. Review the drop-in against any local changes before installation.

From the reviewed source directory as the operator, with the timer still disabled, install the following files.

```sh
install -d -m700 /opt/solara-deploy /etc/solara-deploy/backend /var/lib/solara-deploy
install -m600 docker-compose.yml /etc/solara-deploy/
install -m600 ops/deploy.py ops/verify_release.py ops/release_status.py ops/monitor.py .github/release/release.py /opt/solara-deploy/
install -m700 ops/backup /opt/solara-deploy/
install -m700 ops/cleanup.py /usr/local/sbin/solara-image-cleanup
install -m700 ops/monitor.py /usr/local/sbin/solara-monitor
install -m644 ops/systemd/solara-deploy.* /etc/systemd/system/
install -D -m644 ops/systemd/discord-deploy.conf /etc/systemd/system/solara-discord.service.d/deploy.conf
systemctl daemon-reload
systemctl cat solara-discord.service
deploy() { /usr/bin/python3 /opt/solara-deploy/deploy.py "$@"; }
deploy dry-run
```

Dry-run reads the public scratch image, verifies its signed file and both OCI subjects, checks protected main ancestry and the successful workflow attempt, reports the commit and manual fingerprint and checks local health and disk. It neither pulls application layers nor changes services. A missing first publication, authentication error or verification failure blocks activation. Compare the output with the publisher summary and review the full diff from the running commit, including skipped releases.

## Activation checklist

1. Confirm backups can be restored separately. Verify there is exactly one healthy container per service. Confirm the notifier has observed the current images and any pre-installation tick has finished. Check that the drop-in wraps tick in the deployment directory lock and skips it while switching.
2. Identify the full SHA of the installed main revision and its approved manual fingerprint. Use the reviewed publisher summary or compute the baseline from the trusted source tree with the publisher's fingerprint function. For example, from that reviewed tree run the following command with LIVE_SHA set.

   ```sh
   git ls-tree -rz "$LIVE_SHA" | python3 -c 'import sys; sys.path.insert(0,".github/release"); import release; print(release.fingerprints(sys.stdin.buffer.read(), "")["manual"])'
   ```

3. Run `deploy init "$LIVE_SHA" "$APPROVED_FINGERPRINT"` once. It tags the exact local images for rollback, including individually built workers, and starts paused. Run `deploy status` and `deploy dry-run`. Resolve any manual hold below. Confirm the approved host configuration can also run the old images. Stage player-facing notes through the existing notifier before rollout. It uses its generic message if a draft expires.
4. Only with separate rollout authorization run the following commands.

   ```sh
   deploy resume
   touch /etc/solara-deploy/enabled
   systemctl enable --now solara-deploy.timer
   journalctl -fu solara-deploy.service
   ```

5. Check the live SHA, both worker timestamps, public site and API, monitor notice and one Discord announcement. The notifier observes the new images after the transaction finishes. Its normal two healthy observations and nonce handling still apply. The next switch waits for its live map to catch up.

## Operations and failure handling

Use the deploy shell function above. The timer checks roughly every minute. A new complete tag must remain stable for 90 seconds. Failures back off exponentially with longer waits for rate limits. A busy lock skips the check. Retry an interactive command after the current transaction finishes.

- Use `deploy pause` before maintenance. For a fingerprint hold, review the entire change since the approved version, including schema, data scripts, proxy, Compose and operations files. Perform necessary manual work separately, update reviewed host files as needed, and confirm backward compatibility with the rollback images. Keep automation off for incompatible changes. Run `deploy approve "$REVIEWED_FINGERPRINT"`, then `deploy dry-run` and `deploy resume`. Approval only changes the baseline. No migrations, seeds, resets, infrastructure updates or database restores are automated.
- Each switch verifies a custom PostgreSQL dump using pg_restore and keeps the newest three in data/backups/deployment. Scheduled and manual archives remain separate. Cleanup shares the image lock, protects active and two prior healthy versions by image ID, and only expires managed release references outside that set. Add a separate keep tag to pin a build. Preview with solara-image-cleanup before applying.
- On failed health checks the previous images are restored and checked. Deployment pauses and the failed commit stays blocked after resume. Publish a corrected successor. Check `deploy status`, the journal and the monitor alert. An unfinished switch is recovered before polling, even when paused. If recovery fails, the switching marker keeps Discord silent. Repair the underlying problem and rerun `deploy tick` to retry after backoff. Preserve /var/lib/solara-deploy across reboots. Never clear a pending marker by hand.
- For operator rollback, pause and run `deploy rollback`. This backs up again, restores the prior images and silently resets the notifier baseline under its lock. A different previous fingerprint requires manual compatibility review and explicit approval first. Rollback stays paused and preserves the forward commit boundary. Check status and health before resuming. Avoid plain Compose up or rebuilds outside this controller while automation owns the services.
- To disable, finish any pending recovery, pause, disable and stop solara-deploy.timer and remove the enabled marker. Keep the reviewed configuration and image history for recovery.

## Disposable verification

Run `python3 -B -m unittest discover -s ops` and the publisher tests in .github/release. On an ARM64 Docker test host with postgres:15, node:22-bookworm and node:22-bookworm-slim cached, run `SOLARA_TEST_COMPOSE=1 python3 -B -m unittest discover -s ops -p test_rollout.py`. The random test project uses disposable PostgreSQL data and stand-in application containers. It substitutes registry, public HTTP and notifier calls. Verify real attestations and the host-specific notifier contract separately during operator setup.

## Manual upgrade for the Admin deployments view

This is a manual fingerprint change. Review the diff, pause deployments and finish any pending recovery before installation. Back up the private state directory. Keep the existing read-only GitHub identity and ensure it can also read public PRs, closing issue references via GraphQL and Actions jobs. The optional observer never runs in the game or on the deployment path.

From the trusted source tree as root, update the controller and monitor together. Install the optional Compose overlay only after verifying that the new backend and the rollback backend can run with the read-only mount.

```sh
install -m600 ops/deploy.py ops/verify_release.py ops/release_status.py ops/monitor.py .github/release/release.py /opt/solara-deploy/
install -m700 ops/monitor.py /usr/local/sbin/solara-monitor
install -d -m755 /var/lib/solara-deploy/report
install -m600 ops/deployment-status.yml /etc/solara-deploy/
install -m644 ops/systemd/solara-release-status.* /etc/systemd/system/
systemctl daemon-reload
deploy pause
systemctl enable --now solara-release-status.timer
```

On a fresh install, run the pause command only after initialization. Keep the parent state directory mode 0700. Mount only its dedicated report subdirectory. Never mount the deployment state, Docker socket, monitor files or credentials. The bind takes effect on the next authorized backend recreation. Follow the normal approval, dry-run, staging and activation steps separately. Removing the overlay and disabling the observer on the next planned recreation leaves deployment and gameplay operational.

The controller saves the latest 20 events alongside the private state, independently of rollback images. Only successful image changes update the live release. Records predating this controller may have a commit but no build or time. The observer refreshes workflow and monitor observations about once a minute, pages the comparison from the last healthy commit and caches numeric PR and issue links. Missing metadata is retried on later ticks. Health data over three minutes old is stale. A green run alone never becomes an awaiting or live release. The controller reports waiting tags during verification and identifies manual holds after verification.

Check Admin → Deployments against the controller status and the monitor. Verify that a non-admin receives 403 on `/api/admin/deployments` and that `/api/version` returns only the active build number and deployment time (Unix seconds, UTC). On installations without the mount these fields are null. No database migration or GitHub write access is needed.
