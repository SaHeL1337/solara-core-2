# Game readiness

## UptimeRobot

Create an HTTPS monitor for `GET https://solara-core.de/api/ready`. Expect HTTP
200 and the exact body `OK`. The endpoint needs no account or headers. Allow at
least five seconds for each request and enable both outage and recovery alerts.
Choose a polling interval that fits the desired detection time. A five-minute
interval adds up to five minutes after the server detects a stall.

Check the live URL after deployment with
`curl -i --max-time 5 https://solara-core.de/api/ready`.
Expect `Cache-Control: no-store`. An outage returns HTTP 503 with the body
`Unavailable`. Keep Docker, rollout and rollback checks on the existing liveness
endpoint `/api/health`. UptimeRobot needs no access to the admin report.

## What makes the game unavailable?

The API performs a read-only `SELECT 1` through a dedicated single-connection
pool. The connection and server statement timeouts are each 750 ms, with a
1 s client query timeout. Concurrent checks share a single result for five
seconds. Failure returns 503 even during startup. Public checks read one small
JSON report and never scan orders or perform settlement.

After startup the API also needs recent evidence of successful processing.
The worker records the last successful pass of each loop, including passes with
nothing due. Every 15 seconds it samples outstanding orders and atomically writes
`/tmp/game-health.json` in its container. The host monitor reads this file and
the bots' tick time once per minute. It accepts snapshots up to 60 seconds old.
The release status timer copies the aggregate into the API's existing read-only
report about once a minute, before fetching GitHub metadata. Missing GitHub
data and notification failures do not affect readiness.

| Signal | Warning | Critical, returns 503 |
| --- | --- | --- |
| Worker tick, fleet arrivals, returns, buildings, ships, research, queue sampling or host DB health | Over 90 s without success | Over 180 s without success at the host |
| Orders in one category | At least one order 30 s overdue | At least 10 overdue with oldest at least 5 minutes late |
| Bot scheduler, production and automation, settlement | Over 90 s without success | No |
| Repeated caught failures | Failures in three distinct 15 s windows within the last 12 windows | No, core age or backlog applies separately |
| API server errors | At least five 5xx responses in each of two consecutive one-minute windows | No |

The API allows up to 180 seconds after start for missing evidence. Known critical
incidents still fail immediately. A report older than 180 seconds appears stale,
hides outdated counts and fails readiness. To cover reporting lag, the API also
fails if the last good worker tick, queue pass or backlog sample is older than
240 seconds, even if the cached report previously marked it healthy. A missing
sample cannot resolve a known incident.

## Reading Admin → Deployments

- **Overdue orders** show the count (capped at 1,000 per queue) and oldest
  delay at sample time. Arrivals include inbound miners. Active mining, holds,
  paused ships and future work are excluded. Ship batches use the next hull's
  completion time. Scheduled building levels count once their own deadlines
  pass. Research counts active jobs only.
- **Production and automation** record the automation loop and repeated errors
  during worker resource synchronization and mining. Production accrues lazily.
  A quiet planet, unchanged stock or full storage is normal. Settlement tracks
  freight deliveries, market processing and repeated balancing failures.
- **Bots** report scheduler progress even when no commander is online. A disabled
  scheduler has no tick requirement.
- **API errors** use the most recent 3,000 gateway lines from the last two minutes.
  Readiness and liveness probes are excluded. Logs and player data stay outside
  the report. The host alert sender can read `game.at` (Unix seconds) and
  `game.incidents` (fixed check names mapped to `warning` or `critical`) from
  `/var/lib/solara-monitor/state.json`.

## Verify safely

Use the [playtest setup](README.md) with a disposable database. From the
repository root run these tests.

```sh
npm --prefix backend run test:run -- src/modules/admin/readiness.test.ts src/modules/admin/deployments.test.ts
python3 -B -m unittest discover -s ops
```

The tests simulate failing research while other jobs tick, a timed-out database,
late and future orders, a stopped worker, unavailable GitHub metadata and recovery.
They check anonymous readiness, admin access controls and unchanged game data.
The deployments browser test covers a stale report and recovery on desktop and
mobile. Test notification routing separately using the monitor's test feature.
Leave the live worker and database running throughout.
