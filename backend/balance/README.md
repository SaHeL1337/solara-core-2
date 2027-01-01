# First Light v14

[First Light v14](../src/config/balance/active.json) shifts demand toward isotope as colonies grow. From levels 11 through 20, the Titanium Mine gradually replaces 12.5% of its titanium cost with isotope. Storage, Government Building, Shipyard and Trading Hub replace 20% each. Those shares stay fixed after level 20. The level 24 Titanium Mine costs 80,355 titanium, 45,917 silicate and 22,958 isotope.

These are the new ship costs. Total materials, population, construction times and points stay the same. Existing orders have already been paid for.

| Ship | Titanium | Silicate | Isotope |
|---|---:|---:|---:|
| Fighter | 200 | 150 | 120 |
| Deep Space Excavator | 1,200 | 800 | 850 |
| Battleship | 2,450 | 1,500 | 1,200 |
| Bulwark | 900 | 2,400 | 820 |
| Dreadnought | 3,200 | 4,000 | 2,350 |
| Colony Ship | 12,500 | 11,500 | 16,000 |

Use the [v13 snapshot](first-light-v13.json) for comparison in the Balance Lab. To evaluate market demand during playtesting, compare fulfilled trades in both directions alongside open offers. The simulator does not include player trading.

## First Light v13

Miners cost 160 titanium, 110 silicate and 95 isotope. Mixed fields carry less isotope and ordinary deposits have a 12% chance of being Radioactive. Basic Production gives 3%. The simulator includes mine discoveries, guaranteed analysis, and researched cargo and time savings. It does not simulate other players or shared encounters. Use the bot console to compare local availability within 15 ly, competition, load, distance and ore per ship-hour in the live test.

## First Light v12

The [previous preset](first-light-v12.json) doubles ore in newly generated fields and belts. Settled systems get a stable 30% chance of one extra ordinary field, averaging 1.3 with a single owner. The same rule applies in the Balance Lab. Existing fields, respawn delays, idle expiry, mining rates and cargo holds are unchanged.

[First Light v11](first-light-v11.json) uses rules `aaa88dd785d2`. Levels 1–10 keep their v10 base durations. After level 10, each building approaches a 50-hour final upgrade over its own remaining levels. A Government Building on that planet saves 1.5% of the original time per level. At level 40 this saves 30 hours on the last upgrade. Raising Government itself from 39 to 40 takes 20 hours 45 minutes.

At purchase, the game counts Government levels already built or earlier in the same queue. Existing orders keep their schedules. The discount applies only to building construction. Settings live under **Pacing** in the Balance Lab.

[First Light v10](first-light-v10.json) uses rules `cf41dc16d701`. Initial storage falls from 10,000 to 4,500 per material on new planets and resets. Upgrades add the same amounts as before. Existing planets retain their storage and stocks.

[First Light v9](first-light-v9.json) uses rules `4c6dba0a9c0c`. New homes and resets receive 30% less of each material than [v8](first-light-v8.json). They keep the initial Flux. Prices, production, building durations and existing stock are unchanged. The leaderboard and simulator award one point per 1,000 materials invested in buildings or units, rounded down separately per category. One Flux of research earns one point. Activity totals keep their original units.

Version 8 added High-Speed Freight after Automated Freight. The pacing tables below use [v7](first-light-v7.json). The lab does not simulate trade between players.

## First hour

Compare [First Light v4](first-light-v4.json) with v5 in **Admin panel → Balance Lab**. Choose Harvester, Balanced, Optimizer, one hour and seed 42 to keep playing after the initial ten minutes. In this example v4 finishes the hour at mine levels 5/5/5 with nine ships and v5 at 7/7/7 with thirteen. The exact timing depends on the ores returned.

The playtest checkpoint is a Harvester with mines at 6/5/6 and no production research. Starting from empty stores, the next Silicate Mine takes 12.8 minutes to fund through passive production, down from 82.1 minutes. The Titanium Mine takes 17.9 minutes and the Isotope Collector 18.9 minutes. These are separate choices from the same starting point. Construction time is additional.

The starting grant covers mines from zero to 6/5/6, one Shipyard, Storage and Trading Hub, eight Miners and no exchange with 141 titanium, 371 silicate and 947 isotope left before production. Making one exchange instead leaves room for two Miners with the same buildings. Buying other ships or exchanging twice can still delay construction.

## Construction

Compared with [v6](first-light-v6.json), v7 separates queue size from production and automation research. A fresh account gets 1 Flux and no waiting slots. Construction Queue I, II and III each add one waiting slot on all planets. They cost 1, 5 and 12 Flux and take 30 seconds, 10 minutes and 30 minutes respectively. Basic Production still costs 1 Flux for +1% production. Construction Planning fills open slots and Automated Construction keeps following the plan offline.

Storage starts at 4,500 per material. The bonus follows the original 22% growth curve and rounds to the nearest hundred. Levels 1, 3 and 10 hold 6,700, 12,700 and 67,500 respectively. A new home needs level 4 for a Colony Ship. Non-mine prices grow 30% per level except Housing, which grows 20% for its 60 levels. Every Storage upgrade fits within the previous level's capacity.

Levels 1–5 take at most 10, 20, 30, 45 and 60 seconds respectively. The Trading Hub keeps its shorter level 4 and 5 timers. From level 11 the new late-game curve applies. The worker checks for finished buildings once a second.

In **Admin panel → Balance Lab**, put **First Light · v3** in A and **First Light · v4** in B. Choose Active, Harvester, Balanced, 7 days and seed 42. Under **Settings → Pacing**, compare the starting slots, opening timer and research unlocks. Only these three settings changed in v4. The example's first upgrade drops from 36 to 20 seconds. Repeat with Casual to see the effect of fewer waiting slots between visits. Across the Balanced simulations the Casual median for expansion readiness moves from 61.0 to 79.7 hours. The Active median holds at 55.7 hours.

## Mining and travel

Under **Settings → Flight speeds**, enter one-way times in seconds for a 12 light year trip. Only ship speeds changed in v3. Exported presets still store light years per second. The original [v1 export](first-light.json) uses rules `16fd436a6775`. Importing it fills the new settings with their original defaults. Both sides use today's simulation model.

- At 12 light years, a Scanner takes 2 minutes to arrive, a Miner 4 minutes, a Fighter 8 minutes and a Colony Ship 15 minutes. The slowest hull sets the speed of a mixed fleet.
- Miners collect 24 ore per minute and carry 120. Excavators collect 120 and carry 600. A base round trip to a full field 12 light years away takes 13m for Miners and 11m 24s for Excavators, including five minutes on site.
- Each settled system supports one ordinary field per owner, with a 30% chance of one extra, up to six. Elsewhere, five independent 10% chances give an average of half a field per star. The sites are fixed by star coordinates. Their positions, sizes and grades change when replaced.
- Common deposits contain 2,400–5,999 ore before the reserve. Their cooldown is 30–60 minutes after depletion. Emptying a field ties up its slot. A player can still look further away or visit a regional belt. Belts last 90 minutes and rest for 12 hours.

For a Harvester at seed 42, the seven-day simulation measures total ore returned before overflow. It includes a single fleet with repeat trips, no competing commanders and no belts.

| Activity and strategy | v1 ore | v2 ore | v3 ore | v4 ore | v5 ore | v6 ore | v7 ore |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Active, Balanced | 145,120 | 54,027 | 45,977 | 45,492 | 65,527 | 62,872 | 62,387 |
| Active, Miner | 1,029,113 | 215,148 | 100,278 | 100,374 | 101,720 | 101,720 | 100,374 |
| Optimizer, Balanced | 13,813,788 | 1,503,019 | 861,417 | 861,417 | 1,009,379 | 1,007,007 | 1,003,746 |
| Optimizer, Miner | 110,548,117 | 1,913,352 | 1,440,969 | 1,441,488 | 1,418,135 | 1,418,135 | 1,417,467 |

## What should feel different

The first session should end with a decision already made. A new player can try mining, send a Fighter, exchange local stock and finish one research project. Then saving for the next planet competes with upgrading the home world.

- Start with no buildings, no ships, 1 Flux and 3,920 titanium, 2,800 silicate and 1,680 isotope. The first level of each mine uses six of the 500 available population. Housing adds 300 per level. The starting materials cover a variety of opening orders with room for a mistake.
- A Miner costs 365 total materials and five crew. A full hold brings back 120. Four full trips cover its material cost in aggregate, although the mix of ores matters. The player can fund another mine upgrade or field more ships. A Fighter costs 470 materials and takes 30 seconds in the first yard.
- The Trading Hub still exchanges 1,000 of each material for one Flux. Basic Production costs one Flux. The first choice between Advanced Production, Excavation and Construction Planning costs five Flux each. The second planet license still costs one Flux. The choice to reserve it is meaningful on a new account.
- A Colony Ship costs 16,000 titanium, 13,500 silicate, 10,500 isotope and 50 crew. A level-four yard needs about 7h 42m. This is intended as an overnight order. Larger upfront costs caused long stretches where the expansion strategy saved every resource for a single order.
- Mine prices grow 40% per level and output grows 14%. At level 5 a Titanium Mine costs 153 titanium, 76 silicate and 19 isotope. It produces 770 titanium per hour before bonuses. At level 20 it costs 23,905 titanium, 11,952 silicate and 2,988 isotope and produces 5,497 per hour. Buildings that use no isotope still work when isotope runs out.

## Measured pacing

The initial sweep tested 108 combinations of production, growth, mining capacity and Colony Ship costs. Further passes tuned starting inventory, research, population, individual ship and building prices, and timers. The proposed timings are design targets for testing.

The comparison below uses the lab's Balanced strategy. The medians cover 16 fixed seeds and three classes per activity. Expansion readiness means a completed Colony Ship and enough Flux for the next license. A successful conquest takes additional time.

| Activity | Expansion ready | All mines level 10 | All mines level 20 |
| --- | ---: | ---: | ---: |
| Casual, 3 visits/day | 61.0 h | 2.5 days | 8.0 days |
| Active, 6 visits/day | 48.0 h | 2.1 days | 5.4 days |
| Dedicated, 16 visits/day | 31.7 h | 1.1 days | 4.0 days |
| Optimizer, always online | 21.0 h | 0.6 days | 2.4 days |

For Active players, median expansion readiness ranges from 48.0 hours for Balanced to 64.9 hours for Economic. Miner and Raider take 53.9 hours, Turtle 63.7 and Expansionist 56.3. Rushing a Colony Ship leaves less income to pay for it. Economic waits for level 14 mines before ordering its Colony Ship. Raider earns no combat loot in the lab.

Across 1,152 combinations of activity, strategy, class and seed, all finished initial research by minute ten, 99 reached expansion readiness by hour 24 and all were ready by day seven.

### One opening to try

With Balanced, Active, Harvester and seed 42, start Construction Queue I and Titanium Mine 1 together. Build Silicate Mine 1 and Isotope Collector 1, then take all three to level 2 before building the Shipyard. Queue two Miners, dispatch the first as soon as it finishes, then build a Fighter. Continue through level-three mines, Shipyard 2, Trading Hub and Storage. The first Flux exchange happens at 3m 40s in this opening. Building the Hub earlier allows an earlier exchange. The simulation acts immediately when a slot opens. Allow real players time to read and explore.

| Event | Standard | First Light v7 |
| --- | ---: | ---: |
| First upgrade | 40 s | 10 s |
| First Miner | 2h 40m | 2m 04s |
| First Fighter | 2h 44m | 2m 58s |
| First mining return | 2h 44m | 11m 31s |
| First research | 53h 21m | 30 s |
| Expansion ready | 29h 47m | 42h 22m |
| All mines level 20 | 4.3 days | 5.0 days |

The example reaches mines 9/8/8 and 13 ships at 24 hours, 22/22/22 and 46 ships at seven days, and 38/38/37 after 90 days on a single world. There is no second planet income in these projections.

## Playtest priorities

1. **Try the opening blind.** Watch whether someone finds the Hub and can explain why the first exchange matters. Record their first ten minutes and any time they want to act but cannot afford a useful order.
2. **Try to break the mining pace.** Compare consecutive trips with sending split fleets to different stars. Track income per hour, storage overflow and time spent looking for a new target. Repeat near a belt and with a rival mining nearby.
3. **Play the second day.** The Balanced example starts its Colony Ship early on day two. Try a raid, replace losses and build defenses during that period. Check whether the player still wants to log in and whether tying up the Shipyard overnight feels fair.
4. **Try two neighboring accounts.** Test early raiding against an undefended starting stockpile, then against Sentinels and Planetary Defense. Check whether the winner can finance a Colony Ship too quickly or the defender loses their recovery path. Combat, other players and freight are outside these tests.

## Reproduce the main comparison

From `backend`, run the following command with the existing dependencies.

```sh
./node_modules/.bin/ts-node balance/check.ts
```

The check runs the same simulator as the lab directly for 21 days so the slower milestones fit, and includes a 90-day example. It does not open a database connection. Pass an exported preset file as the first argument to compare a future revision. Keep [the simulation assumptions](../src/config/balance/README.md) in mind when reading the output.
