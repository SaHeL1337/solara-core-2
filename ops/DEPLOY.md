# Opt-in ARM64 game updates

Once installed, merging a reviewed PR is the only approval for routine releases. The existing timer checks the successful protected-main run, the signed release and both image digests. The signed JSON also carries four public Python files and the Prisma schema. The controller stages changed code privately, tests imports and required entry points, then switches one symlink after the game is healthy. An operations-only update advances the processed commit without restarting the game or announcing a game build.

**Trust boundary.** Review changes to `ops/deploy.py`, `monitor.py`, `release_status.py`, `patch_notes.py` and the publishing workflow as root code. Anyone who can subvert the trusted publisher can run code on this host. Signatures establish provenance and do not sandbox Python. Keep the installer, verifier, file list, machine configuration, backup tool, private Discord sender and secrets on the host. A release cannot select extra file paths through the bundle format.

## One-time upgrade from the original controller

The old verifier cannot consume the larger manifest. After merge and publication, use the existing controller to check status, finish any pending switch and Discord delivery, then pause. Stop the deployment, monitor, observer (if installed) and Discord timers and let their services finish. Back up the private state, installed programs, configuration and notifier before replacing anything. Keep the current game running.

Use a clean trusted checkout at the reviewed main commit. Set `REVIEWED_SHA` to that full commit and `SCHEMA_SHA` to the full revision matching the database as actually migrated, usually the live game commit. Check the entire diff since the prior approval. Run these commands on the host only for an authorized installation.

```sh
install -m600 ops/bootstrap.py ops/verify_release.py .github/release/release.py /opt/solara-deploy/
python3 -B /opt/solara-deploy/bootstrap.py "$REVIEWED_SHA" "$SCHEMA_SHA"
ln -sfnT /opt/solara-deploy/current/monitor.py /usr/local/sbin/solara-monitor
```

The installer reads only the named Git objects and preserves the applied schema for comparison. It keeps existing service and CLI paths working. Install the report mount and connect the notifier once as described below if upgrading from before those features. Preserve any host credential drop-ins. Use the existing authenticated deploy CLI for `status`, `dry-run` and the one-time fingerprint approval after checking the publisher summary. Do not initialize again. Verify dry-run on the approved baseline and test the notifier with a mock sender. Restore the timers and resume through the existing rollout procedure. Check the public endpoints, workers, admin view and first announcement. Routine controller releases then need no host commands.

## Database compatibility

The controller compares the full signed schema with the installed version, including across skipped builds. Automatic changes cover new nullable scalar fields on existing public models with ordinary names and no mappings. Supported types are String, Int, BigInt, Boolean, DateTime, Float and Json. For example, adding `lastSurvey DateTime?` on a separate line is supported. Preserve existing lines and omit annotations. A verified dump precedes the transaction. A short lock timeout, conflicting column or other error leaves the application in place. Retries validate existing columns. Extra nullable columns survive an image rollback.

Required fields, defaults, indexes, relations, new tables, renames, removals and unrecognized changes require manual review. SQL files, resets and data scripts are never executed from a release. For an unsupported change, pause and verify the backup, migration and compatibility with both image sets. After the approved manual migration, repeat the stopped installer step with `SCHEMA_SHA` matching the applied schema. Fingerprint approval alone cannot bypass schema checks.

## Prepare a fixed host configuration

- Confirm the project is `solara-core`, Docker uses /var/lib/docker, and Compose v2 or newer supports the flags below. Check the existing scheduled backup, monitor and Discord timer. Ensure both workers write /tmp/last-tick every few seconds.
- Keep 2 GiB plus twice the current database size free on the Docker, state and backup filesystems. Before pulling, the controller also reserves the larger of 2 GiB or four times the combined size of unique ARM64 image layers in the registry. This estimates download and unpacking space, counting the shared backend once. For a 0.2 GiB database and up to 512 MiB of layers, allow 4.4 GiB before pulling. The controller checks actual space again before and after the backup, requiring 2.4 GiB in this example. If a check fails, the running services stay in place.
- Require public GHCR read access to all three packages. Install a recent GitHub CLI with `gh attestation verify --source-digest`. Configure a dedicated host-local read-only GitHub identity for public repository metadata, contents, Actions and attestations. Verify access under the service account (root). Never supply write credentials, a runner, inbound access or Discord credentials to the release. Use a clean root environment without Docker, Compose or GitHub host overrides.
- Review a trusted revision and install regular root-owned copies. Never symlink to a worktree or refresh the configuration from a downloaded release. Review docker-compose.yml for the existing database, network, proxy and runtime settings. Provision /etc/solara-deploy/.env and backend/.env there separately using host secret management with mode 0600. Keep the existing project name and database settings. Include the required Clerk variables. Never print expanded Compose configuration into logs.
- The notifier integration expects the existing root-owned solara-discord service, its tick command, and the lock and deploy.json in /root/.config/solara-discord. Confirm its live map contains the four application image IDs plus nginx. Review the drop-in against any local changes before installation.

For a fresh installation only, verify the two commit variables as above and install from the reviewed checkout with timers disabled.

```sh
install -d -m700 /opt/solara-deploy /etc/solara-deploy/backend /var/lib/solara-deploy
install -m600 docker-compose.yml /etc/solara-deploy/
install -m600 ops/bootstrap.py ops/verify_release.py .github/release/release.py /opt/solara-deploy/
python3 -B /opt/solara-deploy/bootstrap.py "$REVIEWED_SHA" "$SCHEMA_SHA"
install -m700 ops/backup /opt/solara-deploy/
install -m700 ops/cleanup.py /usr/local/sbin/solara-image-cleanup
ln -sfnT /opt/solara-deploy/current/monitor.py /usr/local/sbin/solara-monitor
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

- Use `deploy pause` before maintenance. For a fingerprint hold, review the entire change since the approved version, including schema, data scripts, proxy, Compose and operations files. Perform necessary manual work separately, update reviewed host files as needed, and confirm backward compatibility with the rollback images. Keep automation off for incompatible changes. Run `deploy approve "$REVIEWED_FINGERPRINT"`, then `deploy dry-run` and `deploy resume`. Approval only changes the baseline. Keep firewall, credentials, permissions, Compose, system services and destructive database work manual.
- A failed candidate check or image switch leaves the existing controller active. After interruption the next tick completes a committed pointer change before checking for further releases. For a controller defect after activation, stop the timers and ensure there is no unfinished switch. From /opt/solara-deploy, check the previous build and use `python3 -B -c 'import bootstrap, os; bootstrap.activate(os.readlink("previous"))'` to restore it. This switches code only. Check status and the applied schema before resuming with a corrected release. Restore the private installation backup for a failed initial setup.
- Each switch verifies a custom PostgreSQL dump using pg_restore and keeps the newest three in data/backups/deployment. Scheduled and manual archives remain separate. Cleanup shares the image lock, protects active and two prior healthy versions by image ID, and only expires managed release references outside that set. Add a separate keep tag to pin a build. Preview with solara-image-cleanup before applying.
- On failed health checks the previous images are restored and checked. Deployment pauses and the failed commit stays blocked after resume. Publish a corrected successor. Check `deploy status`, the journal and the monitor alert. An unfinished switch is recovered before polling, even when paused. If recovery fails, the switching marker keeps Discord silent. Repair the underlying problem and rerun `deploy tick` to retry after backoff. Preserve /var/lib/solara-deploy across reboots. Never clear a pending marker by hand.
- For operator rollback, pause and run `deploy rollback`. This backs up again, restores the prior images and silently resets the notifier baseline under its lock. A different previous fingerprint requires manual compatibility review and explicit approval first. Rollback stays paused and preserves the forward commit boundary. Check status and health before resuming. Avoid plain Compose up or rebuilds outside this controller while automation owns the services.
- To disable, finish any pending recovery, pause, disable and stop solara-deploy.timer and remove the enabled marker. Keep the reviewed configuration and image history for recovery.

## Node 26 rollout

The Dockerfiles rebuild both components. The API, worker and bots share the slim
runtime. The frontend still serves static files with nginx. No database migration
is needed for the runtime change.

Changing `ops/images.py` requires manual fingerprint review. Allow space for both
new base images and the deployment reserve. Follow the hold procedure above,
keeping the previous images available for rollback. On the reviewed host, cache
`node:26-bookworm` and `node:26-bookworm-slim` for the image checker and install
the reviewed `ops/images.py` as `/usr/local/sbin/solara-images` per the
[host guide](README.md). After the switch, run the image check and confirm
`node --version` reports v26 in the backend, worker and bots containers. If
rolling back to Node 22, restore the matching checker as well.

## Disposable verification

Run `python3 -B -m unittest discover -s ops` and the publisher tests in .github/release. On an ARM64 Docker test host with postgres:15, node:26-bookworm and node:26-bookworm-slim cached, run `SOLARA_TEST_COMPOSE=1 python3 -B -m unittest discover -s ops -p test_rollout.py`. The random test project uses disposable PostgreSQL data and stand-in application containers. It substitutes registry, public HTTP and notifier calls. Verify real attestations and the host-specific notifier contract separately during operator setup.

## Manual upgrade for the Admin deployments view

This is a manual fingerprint change. Review the diff, pause deployments and finish any pending recovery before installation. Back up the private state directory. Keep the existing read-only GitHub identity and ensure it can also read public PRs, closing issue references via GraphQL and Actions jobs. The optional observer never runs in the game or on the deployment path.

After seeding the controller as above, configure reporting once. Install the optional Compose overlay only after verifying that the new backend and the rollback backend can run with the read-only mount.

```sh
install -d -m755 /var/lib/solara-deploy/report
install -m600 ops/deployment-status.yml /etc/solara-deploy/
install -m644 ops/systemd/solara-release-status.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable solara-release-status.timer
```

Start the observer timer with the other timers after verification. Keep the parent state directory mode 0700. Mount only its dedicated report subdirectory. Never mount the deployment state, Docker socket, monitor files or credentials. The bind takes effect on the next authorized backend recreation. Follow the normal approval, dry-run, staging and activation steps separately. Removing the overlay and disabling the observer on the next planned recreation leaves deployment and gameplay operational.

The controller saves the latest 20 events alongside the private state, independently of rollback images. Only successful image changes update the live release. Records predating this controller may have a commit but no build or time. The observer refreshes workflow and monitor observations about once a minute, pages the comparison from the last healthy commit and caches numeric PR and issue links. Missing metadata is retried on later ticks. Health data over three minutes old is stale. A green run alone never becomes an awaiting or live release. The controller reports waiting tags during verification and identifies manual holds after verification.

Check Admin → Deployments against the controller status and the monitor. Verify that a non-admin receives 403 on `/api/admin/deployments` and that `/api/version` returns only the active build number, deployment time (Unix seconds, UTC) and public release notes. On installations without the mount the build and time are null and the notes list is empty. No database migration or GitHub write access is needed.

## Manual upgrade for public notes and Discord

Install the deployments view first. This change requires separate operator review of the private, host-local notifier. The repository supplies the shared adapter in `ops/patch_notes.py`. Installing it alone does not modify the existing notifier. Pause deployment and finish any pending switch or delivery before updating the controller, adapter and notifier together. Retain the deployment lock drop-in, existing notifier lock, health probes, grouping, two healthy observations, nonce, retry logic and durable image baseline.

1. Install the controller files listed above, including `/opt/solara-deploy/patch_notes.py` as root, mode 0600. In the trusted notifier, import that installed module from the root-owned directory. Keep all notifier settings outside the game.
2. In the existing operator-only staging path used by both the MCP tool and CLI, call `patch_notes.stage(approved_summary, commit=None)` under the notifier lock. Use this adapter as the source for delivery. Replace the draft on edits and call `patch_notes.clear()` on explicit cancellation. Support an optional full commit SHA for a release-specific draft. Leave it unset for a single combined summary covering the next healthy rollout. Restage any existing approved draft after the upgrade. Never feed unreviewed content or issue text to this function.
3. At the point where the notifier would build its outbound payload for a healthy group, use the following adapter while holding both normal tick locks. Supply the observed Docker image ID map and the previous confirmed notifier baseline, including frontend, backend, worker and bots. The controller handles rollback baseline resets separately.

   ```python
   message = patch_notes.announcement(images, previous_live)
   if message is None:
       return  # Keep the existing baseline and retry on the next observation.
   heading = message["heading"]
   summary = message["summary"]
   ```

   Use these strings in the existing heading and body with mentions disabled. Keep the existing send and acknowledgement path. Never clear a newer draft on delivery. The controller tracks which draft was used by ID. An unconfirmed group cannot advance the baseline. For an independently reviewed proxy-only change, resynchronize the proxy baseline silently under the notifier lock before resuming.
4. Verify with a mock sender before enabling either timer. Run `python3 -B -m unittest discover -s ops -p test_patch_notes.py`. Confirm one delivery after a delayed retry, no send on rollback or failure, and identical copy in the game and mock payload. Never send test messages to the community. Resume only through the normal authorized rollout procedure.

The approved plain-text draft lasts two hours and supports up to 500 characters. It is bound just before switching. A failed switch retires that draft to avoid carrying its text to a later build. Expired, unrelated or absent drafts use the same short generic update for both destinations. The host stores ten recent healthy releases, newest first. Rolling back changes the active marker without rewriting their original dates or generating a new announcement. The game reads the confirmed snapshot independently of Discord delivery.
