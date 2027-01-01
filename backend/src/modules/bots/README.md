# Autonomous commanders in First Light

The first human to complete setup starts the trial. The private bot worker runs separately from event settlement and waits for that registration. Compose sets SOLARA_ROSTER to 150. Fresh rosters of 150 have 50 pilots of each class. The scheduler seeds separate attendance, skill and strategy choices using pilot IDs. Admission happens once per universe. Setup and the starting grant run through the user service, under the same galaxy lock as human signup. Players and bots share the same starting systems. [Home selection](../map/settlement.ts) reserves neutral worlds and checks for missions and intelligence before assigning a planet. Natural rifts and field maintenance use the same eligibility for all active commanders.

Keep `SOLARA_BOTS=1` consistent across the services. Pause decisions through the admin panel or stop just the bots service. Switching the environment flag off would also affect registration, raid eligibility and the legacy market job. Never delete pilot rows to restart a season. A pilot whose last planet falls is permanently retired.

All commanders have the same [48-hour attack protection](../users/protection.ts) regardless of the bot setting. A raid, conquest or offensive reinforcement against another commander ends it for every planet, including protection from wormhole raids.

## Pilot behavior

At 150 pilots the attendance groups have 70 Casual, 55 Regular and 25 Dedicated schedules. Skill is a separate setting in pilot memory. The initial skill mix is 70 Casual, 55 Average, 18 Experienced and 7 Competitive. Better pilots make fewer mistakes, plan larger batches and more often prepare for logout. The worker assigns profiles once to older pilots with no skill. This preserves current classes, inventory, visit times and cooldowns. Group settings follow the new attendance groups.

| Strategy | Stored style | Main decisions |
| --- | --- | --- |
| Industrialist | Miner | Expand working cargo capacity, crew and storage |
| Warlord | Raider | Reinvest raid profits and coordinate profitable waves |
| Expansionist | Pioneer | Prepare early colonies and supply them by freight |
| Fortress | Defender | Keep a larger reserve and invest in guns, shields and guards |
| Economist | Trader | Favor passive production, technology and market orders |
| Opportunist | Builder | Switch priorities with hauling demand and raid results |

The journal records the evidence used at decision time. Mining compares up to ten local returns within a day with the public ore forecast. Delivery percentage uses actual materials received divided by dispatched capacity. Overflow compares delivered and collected amounts. Raid profit is loaded materials less ship replacement costs from up to ten recent pirate or planet raid reports among the last 24 combat messages in a day. It excludes Flux, uncollected wreckage and delivery overflow. The local six-hour loss estimate uses planetary combat reports. Combat fleet value includes paid orders and ships away. A stronger neighbour counts as a risk for an hour after a matching fleet scan. Incoming warnings alone give no fleet size information.

### Regional rivals

The [regional rivals plan](../../../../userstories/11-regional-rivals.md) uses up to 64 personal defensive reports over 72 hours, separately from short-term recovery. Reports must name this commander as defender. An attack needs the power of five Fighters to enter this history. A burst within 15 minutes counts once per attacker. Peak observed attack power fades linearly, with up to 50% extra weight for repeat visits. Journal damage includes destroyed defenders and stolen materials. Observed weapons guide local Sentinel and Bulwark goals, bounded by mine development and hull availability. Only the attacked planet shifts to the long-term defensive mix.

Only the public profile key links an opponent to current map targets. A report never supplies current garrison information. Pilots still need their own reconnaissance. Deep intelligence shows openings and expected returns. An unknown return time counts as present. A commander may launch up to two scans and two offensive missions per rival over six hours, separated by at least 35 minutes between scans or an hour between attacks. Successful launches set those limits across origins. A synchronized order counts once. The existing per-target, defeat and admin limits still apply. The journal tracks reasoning for the current planet, including the strongest local threat and the proposed counterraid.

Before logout a pilot can make several normal decisions, each with its usual delay. Estimated time until the next session guides storage and shipyard planning. Eight hours limits the planned backlog, though a single long hull can exceed it. Retiring a pilot, disabling an action or missing a visit never grants extra turns.

## Market decisions

Pilots use the buyer quotes returned by the regular market. They size purchases against projected need at arrival, with room for planned ships and construction. Normally a trade spends at most 30% of inventory. When a store is projected to reach 88% within half an hour, pilots may spend up to half of that stock or list some at a 10% discount. The price check, local capacity limits, active trade check and empire-wide purchase cooldown still apply.

## Extending decisions

1. Add a player-visible projection to `observe.ts`. Restrict it to this commander, including owner and timestamps on personal reports. Never pass raw foreign planet rows to scoring code.
2. Add the action to the intent union and introduce a pure proposer in the registry in `planner.ts`. Read the current player catalogues. Scores express relative preference. A proposer cannot debit a balance, roll a game result, poll another commander's decisions or start a session. A failure drops its proposals for the turn.
3. Map each intent to its player service in `execute.ts` with the worker's existing transaction. Validate ownership, target identity, costs, queue limits, mission requirements and cooldowns there. Bump `controllerVersion` when changing the meaning of pending intents. Old intents expire before spending.
4. Exercise failure, replay and normal settlement with disposable fixtures. The Vitest setup clears database tables. Use an isolated test database.

## What the journal measures

The planner includes the scheduled launch delay in field expiry and pirate reinforcement forecasts. The fleet service checks the pirate tier again at dispatch. A changed forecast cancels the proposed order before ships leave. A commander saving for a Colony Ship ranks shortages by production time after expected freight and market deliveries. It favours deposits containing that resource and trades only stock above the ship cost. It leaves space for local production even if a listing never sells.

The admin conflict panel shows current protection for commanders with planets and a rolling day of hostile fleet launches. Each wave counts once, including recalled orders. Grouping uses the target owner at launch. Peak pressure counts raids, conquests and offensive reinforcements against one commander, excluding scans. Neutral targets, pirates and wormholes are excluded. Compare the human and bot target groups after protection expires before changing economic settings.

The admin panel shows **Online** during an active play session. Visits use a stable local day, a seven-hour sleep interval, a per-empire attention budget and staggered check times. Minutes are reserved at check-in. A missed session is skipped. Planning stores a short-lived proposal. Execution locks the pilot, checks policy and commits the game action, receipt and next check together. A rejection rolls back before recording a cooldown. A pause never recalls an accepted order or stops ordinary researched automation.

The admin journal retains about 200 entries per commander. Target inspection searches that retained evidence, including observed fields. Missing evidence is inconclusive. Preview reranks saved candidates using the original seed and proposed priorities. It cannot simulate new candidates from a wider search, hypothetical combat, different funds or a different schedule. Settings apply at the next check and invalidate older pending decisions. Group pauses and activity exclusions take precedence. Temporary focus expires independently. The 24-hour mining comparison covers completed ordinary trips and counts competition once per fleet. It separates cargo delivered from excess cargo lost to storage limits.

The first version uses a fixed admission roster, local scan and battle history and short cooldowns. It has no model, player messaging, automatic replacements or population editor. Long-term diplomacy, cross-season analysis, automatic skill tuning and delayed operator diagnostics are outside this playtest. Review live tactical access before opening a competitive server. The larger [design and measurement plan](../../../../userstories/10-bots.md) lists further trials.

## Repairing the original playtest

Run `docker compose exec -T worker node dist/scripts/repair-colonies.js` for a read-only preview. The one-time repair assumes the original starting capacity and crew costs. After verifying the counts and taking a backup, append `--apply` to reconcile population and distribute styles in one transaction. Run the preview again to check for zero outstanding changes. The repair preserves inventories, building jobs and crews in flight. It adds the minimum housing needed by oversized neutral garrisons and aborts if an owned planet is over capacity. The style assignment depends on the roster, so avoid running this as a periodic job.
