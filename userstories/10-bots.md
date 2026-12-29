# 10 · Autonomous commanders

**Design complete for the first playtest. Ready for implementation.** This story covers rule-based bots in an isolated universe. Behaviour settings, population size and protection duration are playtest defaults. The active game rules remain authoritative.

**As a commander playing in a quiet universe, I want neighbours I can learn from, compete with and eventually outgrow.** I want to recognise the miner who usually beats me to a belt, sell them isotope, discover they left home exposed, and decide whether the loot is worth losing a good customer. By the time more people join, I should have real experience scouting, fighting and taking planets.

**As a developer, I want to explain any order from what that commander could see and afford at the time.** I should be able to add a new activity without writing another economy, combat engine or simulated game clock. All decisions use ordinary code, configurable preferences and seeded randomness. No LLM, external model, chat service or training pipeline.

**Read by topic** · [Player progression](#rivals-players-can-outgrow) · [Playtest decisions](#playtest-decisions) · [Fairness](#the-fairness-contract) · [Existing NPCs](#before-the-first-bot-joins) · [Sessions](#who-plays-and-when) · [Decisions](#how-a-commander-decides) · [Information](#what-the-controller-can-see) · [Gameplay](#playable-behaviour-by-system) · [Exploits](#recognisable-habits-without-guaranteed-reactions) · [Implementation](#implementation-boundaries) · [Feature changes](#when-the-game-changes) · [Decision journal](#decision-journal) · [Admin controls](#admin-controls) · [Rollout](#rollout-and-acceptance) · [Open questions](#open-questions)

## Rivals players can outgrow

The first job of a bot is to make a local decision interesting. A contested asteroid on day one matters more than a formidable empire on the other side of the galaxy. Most bots should become approachable practice targets as a regular player learns to plan ahead. A few should remain memorable opponents. Players who neglect defense can still lose everything.

| Player experience | How to produce it |
| --- | --- |
| First visits | Several neighbours prioritise cheap Miners and look beyond their own system when local fields are poor. They sometimes reach a good deposit first, sometimes share it and sometimes miss it entirely. |
| First raids | Casual colonies leave real openings through idle time, uneven investment and imperfect scouting. Good reconnaissance helps players choose a worthwhile target and learn what losses cost. |
| First conquests | Most commanders prefer improving what they own. Some settle nearby worlds. A minority actively pursue defended territory. The player can take a developed colony and its building points. |
| Established empires | Adding planets stretches a bot's attention. It may neglect remote worlds, spend surplus on local security or postpone a new campaign. A player who uses templates, supply routes and coordinated attacks well should pull ahead. |

Use the same economic rules throughout. Tune visit frequency, willingness to travel, quality of planning, appetite for expansion and time spent organising an empire. Give most bots a growing preference for consolidation as unfinished work accumulates. Keep expansion possible when they catch up. No fixed planet cap, artificial production decay, deliberate surrender or response to the human's score. Do not remove successful bots to manufacture a rank gain.

### First benchmark for the asteroid game

Run the same starting neighbourhood with and without active neighbours in separate test runs. Keep the roster, field rules, initial map and balance preset the same. In the control run, leave the other commanders idle so their presence still counts for spawning. Compare equivalent periods across several seeds and morning, evening and quiet hours.

- Count a contested trip when another commander actually extracts from the **same occurrence** while the player's fleet is travelling there or mining. Count each trip once. Separate shared extraction, depletion before arrival, debris-only recovery and empty returns. Record the haul delivered, overflow and time committed.
- As a first tuning hypothesis, aim for **one in four to one in two** ordinary mining trips to encounter competition during overlapping visits. Watch quiet hours separately. A healthy mix includes uncontested hauls and profitable shared trips. If the race mostly ends in empty returns, more competition is making mining worse.
- If fields rarely overlap, inspect how many are reachable from two homes, how often bots have idle Miners and whether their forecasts reject every occupied field. Try more miner-oriented neighbours or a wider search before raising activity hours. Never spawn a rival, expose a hidden flight or wake a bot because the player clicked Mine.
- Review the regular player's [All points](../frontend/src/wiki/articles/statistics.md#highscores), planets and ability to win an ordinary raid after days 1, 7, 14 and 30. A useful first hypothesis is that by day 14 a regularly active player can pass the median surviving bot of similar age. Record eliminated empires separately. Use these comparisons to tune the next trial. They never feed the live planner.

## Playtest decisions

| Agreed direction | Implementation for the first trial |
| --- | --- |
| Rule-based decisions only | Score legal options with explicit rules, personality weights and seeded randomness. Past outcomes update bounded memories using fixed rules. Exclude machine learning, model training and inference from this scope. |
| Fresh playtest universe with normal registration | Use a separate, empty game database, isolated workers and the same active preset as the human tester. Register humans and bots through the shared game setup. Leave the existing universe intact. Run neither legacy population seeding nor starter market supply here. |
| Nearby homes 24–48 ly apart from the first test | Use one shared placement policy for everyone. Start neighbours in different systems. Preserve normal registration, starter inventory and travel times. |
| Short grace period against bot aggression, followed by full conquest | Apply restraint to bot decisions against every fresh commander, human or bot. Once eligible, even the last planet can fall. No permanent safety net. |
| Launching a raid forfeits grace against every bot | Commit the loss of protection when a raid on another commander is accepted, even if it later fails. No global announcement. |
| Disclose bots on commander profiles and in the wiki | Provide a compact public commander profile reachable from names on the map and in rankings. Label autonomous accounts there and explain their rules in the wiki. Remove the special NPC suffix from routine map labels for this population. Use the same public name and planet information for both kinds of commander. Keep explicit classifications in admin tools. |

### First hours

Try **48 real hours** from successful initial setup. This duration is a tuning proposal. Cover probes, raids, conquest and reinforcing an attack against the protected owner. Apply the same check to every origin in a campaign. Allow trade, shared mining, rift participation and defending against a current siege. Evaluate eligibility at dispatch against the actual owner, including a neutral target that changed hands during planning. Ordinary arrival checks still apply.

The restraint can only veto an order. It never gives a bot more information for target selection. Do not expose private registration dates, schedule an attack for the expiry instant, or treat a blocked attempt as a reason to return. A bot can buy from, defend or compete economically with a newcomer. Keep human-versus-human rules unchanged. Explain that this is separate from seven-day wormhole raid protection.

**Launching a raid against another commander ends the attacker's remaining grace against all bots immediately.** Commit the forfeiture with the first accepted launch, including a multi-origin raid. A failed validation, preview or duplicate request cannot consume it. A defeat, stale target on arrival or return flight cannot restore it. Warn the player before confirming. Other bots receive no alert or target list. Each must discover the aggressor normally.

For the first test, default to the same forfeiture for starting or reinforcing an offensive siege against another commander. Keep grace for fighting SYSTEM defenders, neutral colonisation, defensive relief, wormholes and scanning. Log probe harassment so we can decide whether aggressive spying needs a consequence too.

## What success feels like

Imagine three established neighbours, all originally given one fresh home.

- In the morning, Lio has an open bid for isotope. Yesterday you sold him some. Today he buys elsewhere before you can fill it. His next ship is already in the yard. You can still beat him to the next colony.
- At lunch, Nera sends probes. You see the anonymous warning. You move a guard in after the scan. Nera attacks on yesterday's assumptions about your habits and loses. She spends the next few visits rebuilding and starts paying for better intelligence.
- In the evening, your usual rival joins you at a wormhole. An attack warning makes them recall. Their contribution remains and you have a choice about committing more ships. If neither of you comes back, the rift can start raiding.
- The next day, a fourth commander has taken Nera's last planet. Her remaining ships are gone. Your earlier report still tells the story. Nobody quietly replaces her with a stronger copy.

These are possible outcomes of independent decisions. There is no script requiring a sale, a battle, a rescue, a rival for each human or a guaranteed place in the rankings. **The universe should keep making sense if the last human logs out.**

## The fairness contract

1. **One ordinary start.** Give each new commander one account, one home, the usual occupied license, an available class, and precisely the starting state from the active preset. Use the same registration, setup and placement logic. No preferred terrain, repeated rolls, free discoveries, extra levels, inherited stock or conveniently placed targets. Select a class once under normal setup rules.
2. **One set of actions.** Every order must have a player equivalent, with the same prerequisites, inputs, limits, payment, timing, uncertainty, warnings, reports, scores and consequences. The game decides whether it succeeds. A bot can impose stricter limits on itself.
3. **One point of view.** Observations come from what that commander could see through the game at that moment. Acting through normal services is insufficient if the target was selected by reading everyone's inventories.
4. **One clock.** Thinking, travel, extraction, shipbuilding, research, sieges and returns take real time. Bots can miss a window. Only player-accessible queues, standing orders and unlocked automation continue during absence.
5. **One independent player per account.** No shared recon, fleet plans, protected suppliers, central target allocation, resource funnel, coordinated bidding or awareness of other bots' schedules. A bot may cooperate through actions any other commander can take.
6. **Real defeat.** Losing a ship, a shipment, a colony or an empire has exactly the normal consequences. No reimbursement, catch-up production, difficulty boosts, secret combat penalties, pity payouts or automatic restart. A human or another bot can eliminate a bot. An eligible human can lose their last world too.

Use normal commander names and the existing reports and rankings. Disclose automation honestly. Do not impersonate a person, send invented player messages, fabricate online presence or pad player counts. A visible convoy, a changed score or a contested mine must correspond to real activity.

## Before the first bot joins

| Existing behaviour | Decision for autonomous play |
| --- | --- |
| [Legacy seeding](../backend/src/modules/npcs/seed.ts) assigns roughly half the planets to up to 14 named empires, with matching licenses. | Never attach a fair-start controller to an inherited empire. Distinguish neutral SYSTEM worlds, legacy owners, autonomous commanders and humans explicitly. An isNpc flag alone must never start a controller. |
| [Starter suppliers](../backend/src/modules/npcs/market.ts) use real stock, but periodically select orders near humans. | Exclude autonomous accounts from this job, even while paused or offline. Disable starter supply in a fair-start experiment. Allow a quiet market. Existing orders still settle normally. |
| [Account creation](../backend/src/modules/users/users.service.ts) can also restart defeated accounts during setup. | Share initial creation and setup, with an internal game identity and no login credentials. Admit a controller exactly once. Never call setup to repair a defeated or stranded bot. |
| [Map generation](../backend/src/modules/map/map.generator.ts) allocates an entire sector for a new home. | Measure actual neighbour distances, available neutral worlds and map growth before choosing a population. A thousand new accounts also means a thousand new sectors under today's rules. |
| [Asteroid maintenance](../backend/src/modules/mining/spawn.ts) counts human occupants for settled systems and belt activity. [Rift events](../backend/src/modules/rifts/events.ts) exclude NPCs from regional openings and raid selection. | Give autonomous colonies the same eligibility as human colonies for field density, discoveries, notifications, regional events, raid targeting and expiry of protection. Keep SYSTEM and legacy test populations separate. Preserve shared regional limits. Test an entirely bot-populated region. |
| [Balance Lab](../backend/src/modules/balance/scenarios.ts) already has play styles, visit frequencies and build plans. | Reuse vocabulary and balance fixtures. The simulator can advance time and assume inputs. Its simulated inventory, optimizer and future results must never drive live orders. |

**A population problem worth testing first.** Home centres on adjacent sector rows can be 142 ly apart. Under [First Light](../backend/balance/README.md), that is about 95 minutes one way for Fighters, nearly three hours for a Colony Ship and 36 minutes for freight. A 36 ly rift can threaten one starting empire and leave every other home out of range. More bots alone may still leave the first day feeling empty.

**Start dense from day one.** Give the playtest its own placement setting in the shared registration path. Generate a neighbourhood with several starter sites in distinct systems. Reserve sites independently of who registers first. Measure home-to-home distance using actual planet coordinates. Aim for each home to have a nearest neighbour 24–48 ly away once the group is populated, with no pair closer than 24 ly. That gives Fighters a 16–32 minute flight and freight a 6½–12½ minute trip. Leave neutral expansion room and ordinary mining opportunities.

Allocate sites under the [galaxy lock](../backend/src/modules/map/sector.service.ts). Keep reserved sites out of neutral colonisation until assigned. Create the starter grant only upon registration. Validate clearances, sector boundaries, shared resources and event density. If no site fits, open another neighbourhood under the same rules. Never select a spawn because a particular human is nearby. Test concurrent joins and compare identical seeded placements with human and bot identities swapped. The current generator remains the baseline outside the playtest.

## Who plays, and when

Give each commander independent traits. Pick a stable routine, attention to detail, patience, willingness to risk ships, interest in expansion, preference for trade, willingness to cooperate, and memory of past encounters. Class constrains available options. It does not choose a personality. An excellent player may visit twice a day. An impatient player may check twenty times and still make poor trades.

| Illustrative routine | Visits on a day they play | Typical visit | Likely behaviour |
| --- | --- | --- | --- |
| Casual | 1–3 | 2–8 minutes | Checks after work, sometimes skips whole days, likes long builds and low-maintenance plans |
| Regular | 3–7 | 3–12 minutes | Morning, lunch and evening windows, occasional quick check on a return |
| Dedicated | 7–15 | 2–15 minutes | Several short checks and an occasional longer campaign, protects reserves and plans around travel |

These ranges describe a distribution, never a quota. Give each account local waking hours, weekday and weekend variations, a nightly absence, occasional missed sessions and longer breaks. Stagger starts and avoid synchronising everyone at midnight, on worker ticks or at new events. For a first trial, require at least seven consecutive hours offline per local day and cap ordinary daily attention at 30, 75 and 150 minutes respectively. Record actual time spent. Apply the budget to the entire empire.

- Plan the next visit independently of hidden world events. A commander may set a fallible reminder during a visit for a known return, deadline or upcoming purchase. It consumes normal attention, respects sleep and can be missed. Never wake on a surprise attack, a new listing or an unseen belt.
- On opening the game, read a limited part of the inbox, overview and alerts. Choose where to focus. Give map searches and fleet planning time. Try 5–20 seconds between simple decisions and 20–90 seconds to reconsider a campaign. Sample delays before acting. Recheck after the delay.
- One session can place several orders. Charge actions and inspections against a finite budget. A supported multi-planet command counts as the same bulk operation a player can use. A loop issuing 500 individual orders is 500 decisions.
- At logout, stop manual orders and inspections. A pending thought is a note for the next visit. An accepted trade, launched fleet, queued build or researched automation keeps running. An empty queue can stay empty for hours.
- A restart during sleep keeps the absence. An outage spanning three visits loses those opportunities. Never replay missed clicks or create a login rush when a worker recovers.

### A first visit in practice

On the first visit a player has no production and no useful history. Give the controller time to inspect the planet, select a research project and place a first mine order. It can start the next affordable producer when the slot actually opens. One commander checks the map while waiting, another leaves after the first few orders. A very short visit can leave a mine missing until tomorrow.

The second visit starts from the actual outcome. Has a resource hit storage capacity? Is there enough for a Shipyard and a first Miner while keeping a path to the third producer? Would a Trading Hub bring the next research project forward? Use these decisions to debug the early balance. A build plan that assumes starting production, a free waiting slot or a ready-made fleet should fail the first test.

## How a commander decides

Use a **small set of competing goals**. Each activity proposes a concrete next step or explains what blocks it. A common selector compares the steps, including waiting or ending the visit. Keep a longer-term intention across visits, such as founding a colony beyond the local belt. Reconsider it when circumstances change.

1. **Observe.** Read current public and owned information, plus a bounded set of previously observed facts. A raid warning may be more urgent than an almost-full mine. Read the actual report before reacting to its contents.
2. **Propose.** For each relevant goal, offer a few legal next actions with cost, earliest useful result, uncertainty, benefit before the next likely visit, and the opportunity being given up. If the goal is blocked, propose a prerequisite.
3. **Compare.** Use the same scale for urgency, progress toward the goal, likely benefit, risk, travel commitment and depletion of reserves. Weight them by personality and context. A resource's value rises when it is the one delaying a planned order. Cap this effect so a one-unit shortage cannot justify spending the whole fleet.
4. **Choose.** Prefer stronger candidates, with a weighted draw among plausible alternatives. Careful commanders compare more candidates and prefer the best more often. Reuse a saved seed per decision. Keep a small preference for finishing a plan to avoid oscillating between goals. Never change skill in response to a human's rank.
5. **Commit once.** After thinking, submit the same intent a player could confirm. Revalidate availability, ownership, price and target. On a rejection, observe again after a normal delay or move on. An unsuccessful command cannot be used to interrogate hidden world state.
6. **Remember.** Record the order, then learn its outcome only when observed. A rich raid increases interest in that area until contradicted. A costly loss raises the desired reserve for a while. A dependable supplier becomes worth checking again. Memories weaken over time. Do not create permanent vendettas.

### An example choice

A commander needs 900 silicate for a planned upgrade. Local production covers it in 42 minutes. A reachable listing costs 1,000 titanium and arrives in 12 minutes. A free mining fleet could cover part of the shortage in 13 minutes if a competitor leaves enough ore.

- A builder who has time to use the upgrade and spare titanium accepts. The same builder logs off and waits if the next visit is tomorrow and stock will fit.
- A miner saving titanium for a Colony Ship sends Miners instead. Another fleet gets there first. On return the commander has to reassess the shortfall.
- A raider sends probes to check a previously profitable target, then discovers the defender replaced the garrison. The sensible next step might be the same listing, if still available.

The expected outcome is calculated from available evidence. The actual result comes from ordinary settlement. No branch promises a successful haul or reserves an offer in advance.

### Mistakes should have an explanation

| Source of error | What the player can observe | How the commander can recover |
| --- | --- | --- |
| Limited attention | An underused Shipyard or overflowing mine | Buy storage or favour longer orders before the next absence |
| Impatience | A short, expensive trade or a nearly depleted field | Reconsider the next quote after a disappointing trip |
| Overconfidence | Attacking from an old report and meeting new guards | Rebuild, leave a larger reserve or rescan |
| Caution | A rival settles the world while a second scan is travelling | Accept more uncertainty next time |
| Distraction | Missing a reinforcement window or arriving after a rift closes | Abandon the campaign and redirect available ships |

Avoid a random chance to delete resources, throw a winning fight or send knowingly illegal orders. Distinguish a poor choice from an implementation bug. An affordable prerequisite ignored forever, repeated invalid orders or buying and reselling the same lot in a loop are bugs.

## What the controller can see

Build a shared, whitelisted player view at the point where a human would open the relevant screen. Give a decision module only these observations. Keep the bot's own plan and past observations private to that account.

| Source | Permitted evidence | Excluded even if available on the server |
| --- | --- | --- |
| Overview, Empire, reports | Own stocks, production, housing, queues, licenses, spendable Flux, warnings, orders and results | Another owner's ledger, account age, login history, activity status or messages |
| Map, standings, local objects | Visible ownership, positions, public scores at their published precision, field details at the appropriate zoom, public operations | A whole-universe search for the richest undefended target, unannounced spawns, respawn or random seeds |
| Scanning and combat | That account's dated reports, resistance bands, identified attackers, proven losses | Exact present resistance, invisible guards, hidden ships and private flight plans |
| Trading | Visible offers at the selected hub, quotes, blocked reasons, own receipts and cargo | Competitor inventory, private orders, off-board reservations or trades still being composed |
| Wormholes and sieges | The public operation view, permitted role-specific data, personal contribution, incoming alerts and displayed forecasts | The next raid victim before launch, undisclosed arrivals or certainty nobody will intervene |

The [raw map query](../backend/src/modules/map/map.service.ts) fetches more than the [player response](../backend/src/modules/map/map.controller.ts) reveals. Share the response projection before using it. Apply the same discipline to fleet alerts, rift participants, mine forecasts and market listings. A visible bot badge, an ID prefix or a name is never a targeting bonus. Represent opponents by opaque references in the planner.

A visit can inspect a few nearby systems, pan to a remembered coordinate, check a public operation or open a report. Charge attention for each. Inspecting a map marker never substitutes for sending probes. Store each learned fact with its source, observation time and ownership context. Keep the latest useful encounters, prune cold records and discard expired opportunities. An ownership change invalidates the live dossier. Historical messages can explain a rivalry but cannot reveal the new owner's defenses. A fresh resource scan cannot refresh last week's fleet estimate.

## Playable behaviour by system

### Build a viable home

- Read the active preset through the [balance configuration](../backend/src/config/balance/index.ts). Today's [First Light](../backend/src/config/balance/active.json) example starts with 3,920 titanium, 2,800 silicate, 1,680 isotope, 1 Flux, no mines, no ships, and one active construction slot. Treat these numbers as a parity test. Never embed a second starter package.
- Keep a path to the missing producers. A player can afford to make mistakes, but a bot should normally avoid spending its last silicate on Fighters while it has no way to acquire more. If genuinely blocked, look for a legal way out through existing ships, trade or another colony. Surface stranded accounts for diagnosis and let them remain stranded if no action is possible.
- A casual builder may spend the first Flux on Construction Queue I to get a waiting slot. A frequent visitor may choose Basic Production first. Someone saving toward another goal can wait. Respect one research project at a time, prerequisites, completed levels, class and all queue unlocks.
- Compare time to the next useful purchase with time to overflow. Increase storage before an expensive order, housing before running out of crew, and Government when the time saved across intended upgrades matters. Build production for expected demand. Keep shipbuilding and construction competing for the same materials.
- Choose fleet composition by job and local losses. A mining home wants idle Miners and probe defense. A frontier world may reserve combat ships. Count ships on missions and in production when estimating replacements. Ships always consume housing at home and cannot permanently transfer. Use class-legal hulls and regular ship production.

### Look for work outside the planet

- **Mining.** Estimate which field will still be useful on arrival. Consider travel, known competitors, extraction rate, hold size, storage on return and likely shortage. Send a sensible partial fleet, split between targets or stay home. Use ordinary sharing, recall, debris, discoveries and overflow. A late trip can return empty. A bot cannot reserve a future asteroid or infer the replacement's rarity.
- **Trade.** Choose between waiting, exchanging local materials for Flux, shipping from a second planet and the [player market](07-player-trade.md). Compare arrival with when the resource is useful. Post only funded offers with an economic purpose. Accept or withdraw under the existing limits. Respect cargo through return, separate Flux exchange recovery, price bands, loot exposure and protected incoming room. Revisit old listings during later sessions. Never buy automatically at the instant a new offer appears.
- **Logistics.** Use the [same freight system](01-freight.md) to bootstrap colonies and prevent overflow. Consider both planets' production, incoming shipments and plans. Don't drain an origin's next essential purchase or bounce the same load back and forth. Use automated freight only after unlocking and configuring it normally.
- **Probing.** Scout neutral and inhabited planets. Select a mode and count based on the information needed, previous resistance reports, risk of detection and replacement cost. After interception, try more probes, a longer mode or a different target. Respect one active scan per commander per target, losses, travel and return. An anonymous warning can justify extra defenses. It cannot identify whom to retaliate against.
- **Exploration.** Explore through map visits, scans and ordinary missions with implemented player outcomes. Add future signal, salvage or pirate choices only when the corresponding [player stories](README.md) are playable. Never award invented exploration loot.

### Fight for a reason

A neighbour is valuable as a trade partner, a source of spoils, a threat or a route to more territory. Personality changes the relative weight. Evaluate the same evidence for a human and a bot. Expect vigorous bot-versus-bot conflict even in a universe containing one human. A bot does not know which player is the tester.

- **Raid.** Compare likely loot that survivors can carry with expected losses, replacement time, flight time and risk at home. Estimate using the [combat rules](../frontend/src/wiki/articles/combat.md) and uncertain intel. Unknown defenders are uncertain, never implicitly zero. A risk-taker can gamble on incomplete information. Repeatedly raiding an emptied world should rapidly lose appeal.
- **Protect.** On seeing a warning, check the arrival time against real build and travel times. Keep or recall available ships where the mission allows it. Guard from another owned world before impact. During occupation the shipyard pauses. Break the siege with relief ships, count on existing defense or concede a doomed colony. A single-planet defender may genuinely have no move.
- **Expand.** Budget the next license against research, secure storage, build a Colony Ship and inspect the target. An uninhabited world can have defenders. A genuinely empty one can be settled with a lone Colony Ship. Do not invent a minimum escort. Evaluate distance, vulnerability and whether a second world can be supplied before committing.
- **Conquer.** Send exactly one Colony Ship with an available license and sufficient occupation strength against an owner. Distinguish winning the opening fight from holding the planet. Account for casualties, repeated defense volleys, longer last-planet sieges, arrivals and a possible sleep window. Use the same [siege forecast](../frontend/src/wiki/articles/conquest.md) once visible. Reinforce, withdraw or support a defender only on a legal side. No refunds for expended Colony Ships.
- **Concrete judgment test.** A survivor group with 15 strength against level 1 Planetary Defense can lose up to 10 on the next five-minute volley. A careful bot should recognise it can fall below the required 10 before making progress. It must not know the defense level without evidence. A reckless bot can still overcommit and collapse.
- **Large empires.** Prioritise threats, blocked colonies, overflowing hubs and strategic fronts. Use researched templates, bulk operations, replenishment and freight under the same conditions as players. Respect Advanced Logistics for synchronised arrivals. Fleets from different origins still fight separately. A large empire can neglect a frontier.

### Cooperate without a hive mind

When a commander checks [Wormholes](../frontend/src/wiki/articles/wormholes.md), compare regional risk, closure forecast, personal contribution, flight time, danger at home and the value of ships elsewhere. A protected beginner can contribute a few Fighters. A dedicated defender may commit heavily to stop a raid. A selfish trader may stay out.

Use the same Join operation and recall behaviour, actual work, shared reward pool, natural expiry, protection and raid damage. No minimum reward, extra roll, prearranged division or guaranteed intervention. A busy region can close a rift while the player sleeps. Track whether beginners still have time to participate. If rifts vanish too quickly, test lower willingness to travel or larger home reserves before changing rewards.

A commander may help a known trading partner break a publicly visible siege if their own evidence justifies the cost. No invisible requests, shared targeting board or perfect timing between accounts. A deeper diplomacy system can wait until players have equivalent tools.

### Losing territory and dying

On a transfer, cancel stale intentions for that planet. The [existing resolution](../backend/src/modules/conquest/siege.ts) handles origin fleets, ship orders, interrupted logistics, licenses, ownership and defeat. A surviving empire may regroup, resupply or attempt reconquest. If its last world falls, retire its controller permanently, including scheduled reminders and outstanding plans. Process accepted orders and history under ordinary game rules. Respect the ordinary highscore lifecycle.

A future wave of newcomers would be a separate population decision. Each would have a new identity, normal starting grant and no inherited memory, territory, research, revenge target or market relationships. Do not automatically refill losses, create replacement accounts near a winner or silently delete successful empires when humans arrive.

## Recognisable habits without guaranteed reactions

**Learning a rival's routine should pay off.** A player who notices an industrial colony routinely fills storage before breakfast has found a good raid target. Sending one cheap probe every morning should never reliably make the same commander empty its defenses. The design test is whether a small repeatable input can extract disproportionate value or immobilise a bot indefinitely.

### How a bot changes its mind

1. **Treat a signal as evidence.** A warning, competing fleet or new offer can change an estimate during a visit. It never directly orders a recall, purchase, counterattack or reinforcement. Include continuing the present plan as an option.
2. **Limit the cost of reacting.** Consider the credible loss avoided, the opportunity given up and the ships, cargo, Flux and attention already committed. Keep reserves for independent goals. Cap speculative commitments across all planets and counterparties so splitting an order or rotating accounts cannot multiply one bot's budget. Do not cap genuine defense against an immediate, visible threat this way.
3. **Remember outcomes.** Keep bounded, persistent summaries of comparable decisions, evidence quality, commitments and realised results. Associate them with an identifiable opponent only when the game revealed one. Also track the location, action and goal. Repeated alerts about one incoming fleet count once. Unresolved trips consume capacity without being counted as losses.
4. **Adapt proportionally.** After poor outcomes, ask for better evidence, commit less, prefer another opportunity or wait. Similar unconfirmed signals add less weight. Fresh credible evidence, better terms, successful outcomes and time can restore interest. Avoid fixed strike counts, predictable expiry times and permanent blacklists. A new owner never inherits another player's reputation.
5. **Keep playing.** Reserve attention for ordinary development. A stream of low-value events cannot keep a commander inspecting the same alert, resetting its sleep window or spending every visit on retries. A genuine incoming conquest or ongoing siege remains visible and actionable even after a flood of probes.

| Repeatable tactic to test | Expected behaviour | Legitimate play to preserve |
| --- | --- | --- |
| Send one Miner, recall it, then repeat to scare competitors off a rich field | Estimate remaining ore and competing extraction. Consider the cost of abandoning a trip already underway. Repeated sightings of the same fleet do not multiply its strength. | A large genuine mining force can make a trip uneconomic. A player can still beat a rival to the field. |
| Send cheap probes or small raids to draw out the entire garrison | Keep a viable home force. Reassess only on observed changes. Anonymous scans never identify a culprit. Repeated feints alone cannot force a sortie. | A credible threat can still divert ships. A well-timed ambush can win. |
| Leave bait resources, slip in guards, destroy the attacker and repeat | After a costly surprise, lower confidence in that target's old reports. Compare the cost of a new scan, a smaller expedition, another target or staying home. | Genuine rich targets remain attractive. A skilled player can exploit stale intelligence. |
| Split overpriced offers, move them between planets or alternate makers | Compare delivered value with real need and alternatives. Include incoming goods and outstanding exposure. Once the shortage is covered, further purchases need a new purpose. Check both materials and Flux. | An urgent buyer may pay a premium. Repeated fair business with the same supplier stays attractive. |
| Repeatedly loot a colony or destroy a freshly rebuilt fleet | On later visits, reconsider exposed stock, defenses, replenishment targets and transport using ordinary controls. Avoid deliberately rebuilding the exact losing force forever. | Players can profit from weak defenses and conquer the planet. No hidden stash, immunity or retroactive loot reduction. |
| Join and leave a rift or move small forces around a siege to pull reinforcements | Evaluate remaining work, credible danger, sunk travel time and home risk before changing course. Review the combined commitment across origins. | Real help, withdrawal and changes in public forecasts can alter decisions. |

These safeguards govern choices. Avoid special settlement rules for people who interact frequently with bots. Repeated profitable trades or victories alone are insufficient evidence of abuse. Cross-account patterns belong in aggregate admin diagnostics. Each commander still learns exclusively from its own observations.

## Implementation boundaries

Keep the controller under [the NPC module](../backend/src/modules/npcs/). Separate the scheduler, player observations, decision modules, action execution and private diagnostics. The planner is a pure function of observed state, personality, remembered facts, time and a reproducible decision seed. It has no database, network, admin access or access to the game's random generator.

### One small interface for new activities

| Step | Contract |
| --- | --- |
| Observe | Fetch an allowed screen or report as this commander. Attach game time, subject, scope and freshness. A fact the player cannot see must be absent. |
| Propose | Return zero or more intents. Include the goal, player command and arguments, evidence references, expected benefit, risk, opportunity cost, decision time and expiry. Waiting is always available. |
| Choose | Compare the best few candidates after checking session and attention limits. Save the choice and assumptions. Suggestions never reserve resources. |
| Execute | Recheck the controller, intent and current permissions. Pass a normal player command through the same authoritative validation and mutation path. Return an accepted reference or normal rejection. |
| Review | Observe public outcomes and private reports on a later check. Update only the bot's own plan, relationship memory and beliefs. |

### When the game changes

**As a developer, I want to add, rebalance or retire a feature without rewriting each personality or restarting the population.** A bot remembers that it wants to fund a Shipyard upgrade. Buying silicate is one way to get there. If the market closes, it can still mine, ship surplus from home or wait for production.

Use a registry of small activity modules. Each module declares the player actions it understands, the observations it needs, the outcomes it can estimate and the command versions it supports. Connect modules to game services in one place at startup. Only this integration layer needs to know which service implements an action. Keep game rules, costs and unlocks in the shared game code. Keep the scheduler and selector independent of feature names, database tables and UI routes.

During a visit, match registered modules against the features enabled in this universe and the actions visible to this commander at this planet. A visible but locked action can suggest a prerequisite. A hidden action provides no evidence. Request detailed quotes only for a few promising options within the visit budget. Recheck permissions and the quote when the commander actually commits.

| What changes | How bots adapt |
| --- | --- |
| A mine costs more or a convoy travels faster | Read the current player quote. Reconsider an outdated plan before spending. Existing accepted orders retain ordinary game semantics. |
| A new mine, ship or technology uses familiar mechanics | A generic planner can consider it immediately if the shared catalogue describes its costs, requirements and effects in terms the planner understands, such as extra silicate per hour or cargo capacity. Test with an unfamiliar item ID. |
| A new mechanic introduces a new decision | Ship a small module with the feature. For [wreckage](05-wreckage.md), read a visible wreck, estimate recoverable cargo and risk, propose a legal salvage order and interpret its report. Mining and salvage can compete for the same ships without calling each other. |
| A feature is disabled, removed or incompatible | Exclude its proposals. Drop only the affected pending steps, reminders and invalid assumptions. Reconsider the underlying goal using other modules. Preserve unrelated plans, personality, history and normal sleep. |
| One module fails to load or repeatedly errors | Isolate the failure, back off that module and alert the administrator. Continue unrelated actions. If a shared safety check such as ownership or grace is unavailable, block every action that needs it. |

Score outcomes such as time saved, resources delivered, risk to the home fleet and progress toward expansion. This lets a new activity appeal to existing personalities without adding a separate rule for every character. A wholly new mechanic needs explicit decision support. Never infer permission or value from a display name, invoke arbitrary API endpoints or treat an unknown effect as free.

**Persist goals separately from orders.** Save a pending choice with its action ID, contract version, quote assumptions, expiry and unique command ID. After a restart or release, check the receipt first. If already accepted, follow the ordinary outcome exactly once. If acceptance is uncertain, reconcile before committing replacement resources. If definitely unsubmitted and obsolete, discard the choice. Never translate an old order into a different purchase or replay missed turns. A feature retirement must provide ordinary settlement or migration for outstanding orders from humans and bots alike.

**Make missing support visible during development.** Compare the player action catalogue with the registered modules in automated checks. Flag every new or changed gameplay action lacking a compatible handler or an explicit reason for exclusion. Show unsupported effects, expired exclusions and removed dependencies in the admin coverage report. Treat support for a new progression requirement as part of shipping that feature. For example, if mines later require [power](09-planetary-power.md), test that a fresh bot can obtain power and resume production. Silently skipping a mandatory prerequisite would strand every new empire.

### Existing integration points

| Intent | Shared game path |
| --- | --- |
| Inspect local work, alerts and special reports | [Player state](../backend/src/modules/users/users.service.ts), [defense alerts](../backend/src/modules/fleet/alerts.ts), [scans](../backend/src/modules/scans/scan.service.ts) and [rift overview](../backend/src/modules/rifts/overview.ts) with the same player-facing projections |
| Build, research, replenish | [Construction](../backend/src/modules/buildings/buildings.service.ts), [Shipyard](../backend/src/modules/ships/ships.service.ts), [research](../backend/src/modules/techtree/techtree.service.ts) and [Empire orders](../backend/src/modules/empire/orders.ts) |
| Trade and deliver | [Flux exchange](../backend/src/modules/trading/trading.service.ts), [market](../backend/src/modules/market/market.ts) and [freight](../backend/src/modules/freight/freight.ts) |
| Expand and fight | [Licenses](../backend/src/modules/empire/licenses.ts), [fleet dispatch](../backend/src/modules/fleet/fleet.service.ts), [multi-origin launches](../backend/src/modules/empire/operations.ts) and [conquest](../backend/src/modules/conquest/conquest.service.ts) |

Share the game commands below the authenticated human routes. Use a server-bound actor identity. Never forge login tokens, expose a route to act as a bot or trust a client-supplied actor. Move any controller-only game checks into shared validation before enabling that action. Enforce equivalent per-commander action limits and the same player-visible error handling. The planner cannot call settlement, admin reset, seeding or grant functions. Actual outcomes stay with the [existing worker](../backend/src/worker.ts).

### Durable sessions, safe retries and scale

- Persist a controller record per admitted account with status, version, routine, traits, decision sequence, next visit or decision, session end, remaining attention and current objective. Store grace and forfeiture for **all** new starts in game state. Keep combat and economy state in the existing game tables.
- A separate bounded worker claims due controllers in small indexed batches. Use an expiring lease with a version check and one active decision per account. Before committing, confirm the account is alive, the session is open and the lease is current. Pausing an account invalidates pending decisions.
- Assign a stable command ID to each decision. Store a receipt in the same transaction as the game mutation. Reuse existing request IDs where supported. For commands without them, add transactional deduplication before enabling automated execution. A crash after payment and before acknowledgement must yield the original result. A queue of overdue decisions does not entitle anyone to extra turns.
- Limit concurrent work, map bounds, candidates, observations and memory. Prioritise player requests and existing game ticks over bot decisions. On overload delay or skip a turn. Back off after recurring errors and pause a broken controller with a reason. No full galaxy scan per bot, timer per planet or unbounded decision history.
- Provide global, group, per-commander and per-action switches. A stop prevents new decisions and launches. Real fleets, sieges, accepted deals, queues and normal researched automation continue. Display that distinction clearly. A preview mode can explain a proposed order without executing it or modifying live memory.

### Decision journal

Keep a bounded, admin-only journal searchable by commander, colony, goal, activity, outcome and time. Show the decision summary first. Expand it to see the observations and their ages, competing options, costs, selection reasons, controller and module versions, decision seed, command receipt and next planned visit. Link later results back to the original decision. Keep **expected** and **actual** outcomes separate so a bad result does not rewrite what the commander knew.

Store structured reasons and a short readable snapshot at decision time. Old entries must remain readable after a feature is renamed or removed. Group repeated failures and distinguish waiting, an unmet prerequisite, a disabled feature and a broken module. Exclude raw account payloads, private communications and future game randomness. Never publish schedules or intelligence to opponents.

> **18:42 · Lio chose internal freight.** Shipyard upgrade short 900 silicate. Local wait 42m. Best visible offer arrives in 12m and costs 1,000 titanium reserved for the Colony Ship. Own surplus arrives in 16m. Dispatch accepted. Next planned check around 19:10.
>
> **18:44 · Nera went offline.** The last garrison report is 68 minutes old. A new scan would return after this visit. Keep the Fighters home and revisit the target tomorrow.
>
> **19:10 · Lio reviewed the delivery.** All 900 silicate arrived. The Shipyard upgrade is now queued.
>
> **19:17 · Mara changed plans.** Salvage was disabled before dispatch. No ships left home. Still short 600 titanium for Storage. A metallic asteroid is in range. Sent five Miners.
>
> **19:24 · Mara kept mining.** One rival Miner arrived. The field still has enough ore to fill our holds. Recalling would give up an estimated 360 titanium.
>
> **20:05 · Nera postponed a raid.** The last two visits to this target cost more in replacement Fighters than the loot paid for. The garrison report predates both battles. A fresh scan is worth more than a third attack.

### Admin controls

**As the administrator balancing a young universe, I want to find out why nobody contested a belt, change one behaviour and check whether it helped.** Put the controls alongside the decision journal. Start with a roster showing routine, current goal, last useful action, next visit, recent setbacks and any blocked capability. Filter by region, activity and play style. Open a commander to inspect its evidence and alternatives.

| Control | Scope and effect |
| --- | --- |
| Inspect a location | Select an asteroid occurrence, trade or battle. Show who actually considered it, who committed, expected versus actual results and the recorded reasons for passing. Distinguish offline, outside the inspected area, unavailable ships, poor return and unknown. Never invent a reason when the journal has no record. |
| Tune a population | Adjust the mix for future registrations. For an existing group, change visit ranges, attention, mining search distance, trade willingness, risk, home reserves, consolidation and cooperation within bounded ranges. Keep individual variation. Preview how many commanders will change. |
| Guide one commander | Temporarily favour a goal such as developing mines, rebuilding defense or saving for a colony. Set an expiry and show competing priorities. A preference can lose to an emergency or lack of funds. It cannot issue an order, create a visit or force a named target. |
| Pause and resume | Stop new decisions globally, for a group, for one bot or for an activity. Recheck the switch before dispatch. Explain which accepted missions and player-accessible automations continue. Resume on the next eligible visit with fresh observations. |
| Compare and undo | Replay a saved observation with the same decision seed and a proposed setting. Show which candidates changed and why. Apply a versioned change with a reason, previous value, author, scope and optional expiry. Rollback restores settings for future decisions. Completed game events stand. |

Use the existing server-side admin permissions. Validate settings and record every change. Apply ordinary tuning at session boundaries, emergency stops immediately. Show the effective settings and version on each decision. Keep individual overrides, detailed schedules and live tactical evidence in the isolated playtest. On a shared competitive server, restrict operators who also play to delayed, aggregated diagnostics and audited population settings. Keep emergency stops available and visible in the audit history. Never expose a way to send a bot's resources to a chosen account or order it to vacate a planet.

**Example balancing pass.** Filter the last day to ordinary fields reachable by multiple homes. If most awake neighbours had idle Miners but skipped every occupied field, replay those choices with a lower penalty for competition. If the ore forecast already accounts for the other fleet, remove the duplicate penalty. Change one setting in a small group, leave a comparable group unchanged and compare shared trips, empty returns, delivered ore per hour and time to the next upgrade. Undo the change if it mainly produces empty journeys.

## Rollout and acceptance

**Suggested first group.** One human and 12 new bots in the isolated playtest universe. Begin with six casual, five regular and one dedicated commander across several nearby systems. Mix classes and preferences independently. Include several miners with different routines and two regulars with different attitudes to risk. Stagger setup within the opening playtest window. No pre-aged empires. Keep a second reproducible all-bot trial for comparison.

| Stage | Playable result | Gate before expanding |
| --- | --- | --- |
| 1 · Fair starts | Dense placement, admission, profiles, wiki disclosure, schedules, observations, command receipts, grace, journal and admin controls | With the same preset and site, fresh human and bot gameplay snapshots match apart from identity and ordinary random choices. No legacy accounts or market supplier. Concurrent registration creates one home and grant per account. |
| 2 · Independent economies | Build, research, produce ships, mine, exchange Flux, trade and deliver | First demonstrate a shared asteroid, inspect both decisions and compare against idle neighbours. Trace every incoming resource to ordinary production, a debit, a return or a reward. Confirm an empty market stays empty without a willing seller. |
| 3 · Rivalry | Scout, raid, settle, defend and recover in the bot-only trial | Watch a failed probe, an informed retry, a guarded target, an unprofitable raid and a contested neutral settlement. Verify the survivor rebuilds legally or chooses to wait. |
| 4 · Shared risks | Enable wormholes, offensive sieges, relief, multi-planet logistics and permanent elimination | Observe a joint closure, a failed operation, a raid on an eligible bot, a siege reversed by relief and a final defeat that persists after restart. |
| 5 · Mixed play | Enable the full activity set with human competitors after fairness checks | Demonstrate protection, an explicit warning before forfeiture, retaliation, conquest in both directions and a safe stop. Rehearse on separate fixtures before risking the tester's empire. |

Stages are implementation gates. Start the scored mixed trial with fresh registrations once the gates pass. Do not give the human or bots several days of progress while one side lacks its full action set. Use isolated scenario fixtures for rare outcomes. Never manufacture a live result to pass a gate.

### Definition of done

The first version is complete when all five stages work in the isolated universe, the release checks below pass and the administrator can trace a contested mining trip from observation through settlement. Replaying a decision with the same observations, memory, rules, settings and seed must reproduce the choice without changing the game. Record competition and progression results for tuning. Missing a proposed balance target calls for review, never a forced outcome.

### Tests that should fail a release

1. **Information leak.** Duplicate a scenario and change a hidden garrison, stockpile, next asteroid roll, private order or human login time. Hold observations and decision seed constant. The same choice must result until new evidence appears. Change one bot's report and verify a second bot learns nothing.
2. **Different rules.** Submit identical actions from equivalent human and bot states, including invalid class, full housing, queued license, locked technology and exhausted cargo. Compare acceptance, cost, available stock, scheduled time, warnings, reports and points. Repeat with a changed balance preset.
3. **Impossible reaction.** Launch an attack just after logout. No new manual order or observation until the next visit. Existing planetary defense, stationed ships and legitimate automation still function. Repeat during an outage and at a session boundary.
4. **Grace bypass.** Attempt each hostile action against a fresh owner at both sides of the cutoff. Check neutral ownership changes, offensive reinforcement, multi-origin attacks and defense. A rejected raid preserves grace. A committed raid removes it against every bot without broadcasting the attacker. Rift protection remains unchanged.
5. **Duplicated command.** Run two workers, expire a lease, race for one offer and restart between order acceptance and acknowledgement. Exactly one charge, reservation, queue entry or launch per accepted intent. Returned or destroyed ships cannot be dispatched twice.
6. **Ghost empire.** Capture a bot's last planet while it has a pending order, a listed trade and ships abroad. Verify ordinary settlement, lost fleets, stopped decisions and no resurrection after a restart. Another bot cannot inherit its intel.
7. **World bias.** Swap which accounts have controllers in an otherwise equivalent region. Regional eligibility, spawn limits, attack risk, scoring and progression must follow game conditions. A bot-only region must still be able to host shared events and suffer raids.
8. **Service impact.** Compare human request latency and overdue job ages against the same workload with controllers paused. Increase account and planet counts separately. If mission, build or market settlement starts slipping, reduce bot throughput before adding population.
9. **Feature additions.** Introduce an unfamiliar producer with known effects. Verify a bot can evaluate, unlock and buy it through the ordinary build command. Register salvage in one test universe only. Verify it competes with mining when visible and has no effect on a second universe with the same observations and seed.
10. **Feature retirement.** Disable the market between choosing and confirming a trade, then restart with its decision module removed. The bot keeps its supply goal, spends nothing on the obsolete order, finds an alternative or waits, and continues building. Repeat after acceptance. The original trade settles once and its journal entry remains readable.
11. **Partial failure.** Break one optional activity and remove a shared safety check in separate trials. The first leaves unrelated decisions running. The second blocks dependent orders. Neither produces an endless retry loop. Both leave an actionable diagnostic.
12. **Repeatable bait.** Run each tactic in the [exploit table](#recognisable-habits-without-guaranteed-reactions) once, repeatedly and with varied timing, origins, amounts and counterparties across several seeds. Compare against identical starts without bait. Track the instigator's net gain after costs, losses inflicted, reactions per signal and productive time denied. Fail if cheap repetition reliably forces disproportionate commitments, indefinite paralysis or repeated purchases beyond demand. Restart mid-trial to check that memory survives. Then introduce a real threat or fair deal and verify the bot can still respond.
13. **Admin intervention.** Confirm a preview leaves live decisions, seeds, memory and resources unchanged. Change one group's mining preference, verify other groups retain their settings, exercise expiry and rollback, and pause between planning and execution. Check the audit trail and reject unauthorised reads and writes. No change may bypass sleep, action limits, grace or normal game costs.

### What to measure before balancing

Review after the first hour, day, three days and week. Pair a few individual timelines with distributions across classes, routines and repeated seeds. Compare like-for-like starts by age and minutes of attention.

- **Life nearby.** Time to first visible neighbour activity, first shared field, first real offer and fill, first probe, first raid and first contested colony. Count empty regions and actions involving other bots while the human is offline.
- **Progress.** Mine levels, active and idle queue time, missed capacity, first research and license, ships lost and rebuilt, time to second world, empires stranded or eliminated, and share of territory held by the leader.
- **Fair pressure.** Attacks per exposed neighbour, repeat victims, probes per raid, simultaneous attackers, opportunities to defend and causes of losses. Compare humans and bots after accounting for distance, strength and exposure. Watch for dogpiling without giving bots a shared private target list.
- **Economic health.** Successful trades versus unfilled offers, concentration by pair, price extremes, starter Flux transfers, rift income per participant, shared closures, rifts sealed before anyone nearby could arrive, mining yield and repeated overflow.
- **Variety.** Compare opening orders, visit times and reactions to the same shortage. Look for meaningful overlap and exceptions. If every miner makes the same choices, improve the evidence and trade-offs before adding noise. If dedicated players win every encounter, inspect their information and reaction timing first.
- **Playtester verdict.** Can the human name a dependable supplier, a dangerous neighbour and a vulnerable rival from actual events? Did an opponent ever surprise them, make a recognisable mistake or force a change of plan? Which loss felt unfair, and does the journal explain it?

## Open questions

These questions can be revisited with playtest evidence. Use the defaults below for implementation.

| Question | First playtest default |
| --- | --- |
| Should a new commander be able to spy freely under grace? | Preserve grace for scans initially. Monitor repeated probing. Consider identified hostile scans only if players exploit the rule. |
| Should offensive siege support also end grace? | Yes, for an accepted attack on an inhabited world. Defensive relief and fights against SYSTEM remain safe. |
| Do human restarts renew grace? | Give a genuine fresh start the same window. Track repeats separately and revisit before public release. Bots never restart. |
| How aggressive should repeated attacks be? | Allow real finishing blows. Let depleted loot, rebuilt defenses, competing targets and fatigue reduce repeated raids. Review concentrated pressure before adding a hard cooldown. |
| What if the only active trader dies or one bot owns the region? | Preserve the outcome. Review why trade dried up or expansion ran away. Compare a later trial with a different mix of interests and stronger consolidation preferences. |
| What happens when humans arrive in numbers? | Stop admitting new bots first. Let existing empires face normal competition. Decide separately whether to offer a human-only season. |
| Should reputation affect decisions? | Remember a few direct dealings, identified raids and visible cooperation. Keep it private and fallible. Defer formal alliances, negotiation and player-facing reputation scores. |
