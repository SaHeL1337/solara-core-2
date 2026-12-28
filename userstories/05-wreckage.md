# 05 · Public battle wreckage

**As a nearby commander, I want to notice the aftermath of a major battle and send Miners, even if I took no part in the fight.**

## What the player sees

A battle ends at a planet. A short, unpredictable time later a drifting wreck appears a few light years away. Everyone in the area sees the same marker and has the same right to salvage. The attacker and defender receive no exclusive window, automatic claim or advance coordinates.

Select the wreck to see recoverable metals, time left, active Miners, inbound traffic and a depletion estimate. **Salvage** suggests available Miners using travel time, remaining cargo and home storage. Link the site from Fleet activity. A late arrival can leave with nothing, so warn when the expected yield is small.

## What creates a wreck

Start with resolved ship battles against players, NPC planets and pirate outposts, including opening conquest battles and attempts to break a siege. Use actual ships destroyed on both sides. Exclude scrapped units, scanner interceptions, automatic fleet removal on conquest, building losses, transported loot and simulated fights.

For a first playtest, require 100,000 units of combined standard material cost destroyed. Recover 20% of each material, rounded down, subject to a configurable total ceiling. Scale down proportionally at the ceiling. Count no Flux, population, unbuilt ships or resources already looted. Keep the recovery fraction below the cheapest eligible replacement cost if discounts are added.

A battle destroys ships worth 120,000 titanium and 80,000 silicate. The wreck contains 24,000 titanium and 16,000 silicate, even if the winner also stole 70,000 titanium from the planet. A qualifying fight creates one wreck at most.

## Placement and fairness

1. Save a pending wreck with the battle result, loss breakdown, battle position and a unique battle ID. Choose a server-side release delay between 20 and 90 seconds. Do not expose the time, location or target ID before publication.
2. At release, sample a random free integer position in a ring 5–12 light years from the fight. Choose among valid positions without preferring the attacker, defender or nearest owner. Never place it on the combat coordinate.
3. Enforce the [shared placement rules](README.md#temporary-map-sites) under the galaxy lock. Include other wrecks created in the same tick. If crowded, expand the search to 18 light years and retry for up to five minutes. If no valid spot exists, record a skipped spawn. Never stack markers.
4. Publish one active site to everyone at once. Accept a launch only against its active ID. No dispatch to a future wreck by coordinate, waiting at the battlefield, redirecting a pre-launched fleet or salvaging directly from the combat report.
5. The public lifetime starts on publication. Show a restrained local pulse and an optional map filter. Nearby players can opt into a grouped notice. The battle report can link the public wreck once it exists.

## Recovery

Use existing Miner and Excavator rates, cargo, concurrent extraction, recall and return logic. No combat between salvagers. Apportion extraction by active rate over each time interval and cap each hold. Reuse the asteroid late-arrival reserve carved out of the original total. Never mint extra material. No mineral discovery rolls. Expire after 30 minutes or depletion. Stop work, return partial loads and retain the record for inbound recovery and reports. Wrecks never respawn as asteroids.

## Acceptance checks

- Below-threshold combat produces nothing. Replaying a qualifying battle or restarting during the delay produces exactly one public wreck when space exists.
- Simultaneous battles in a crowded area produce distinct valid coordinates or a recorded skip. Verify spacing at the map's closest zoom and a fully blocked test ring.
- An uninvolved third player can start first. The winner cannot learn the spawn position before other players or reserve the site.
- For each material, recovered amounts plus remainder and expired amounts equal the initial pool, including simultaneous mining, early recalls and late arrivals. Delivery reports show home storage overflow separately.
