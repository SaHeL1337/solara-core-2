# 06 · Regional events

**As a player checking the map, I want to see something unusual happening nearby and know whether I have time to participate.**

## First release · Meteor shower

A faint stream crosses the affected system. At local zoom, three to five small asteroids appear in staggered waves over 30 minutes. Some favor titanium and others favor silicate or isotope. Each field uses ordinary shared mining. Staggering leaves something for players who arrive after the initial rush.

> **Meteor shower · Galroos**
> Two fields active · Another wave in 6 minutes · Ends in 22 minutes
> **View system** · **Find isotope**

At galaxy zoom show one subtle marker at the system, with the time remaining. At local zoom give event fields a distinct rim and a link back to the event summary. Animate the meteor trail only. Coordinates stay fixed, arrival times remain predictable and reduced-motion mode keeps the same information. No full-screen interruption.

## Scheduling and participation

- Schedule per inhabited region. Start with one event at a time, at least two hours of rest and a randomized next start. Rotate eligible systems across different times of day. Avoid piling events onto an active wormhole or regional belt in the first playtest.
- Use one shared event record with a beginning, end and scheduled waves. Create each wave once using the [shared placement rules](README.md#temporary-map-sites). If the area is crowded, reduce the number of fields. Never move an existing object.
- Show a single optional Overview row to commanders with a nearby planet. A player with many nearby colonies sees the event once. Any commander who can reach it may participate. No daily attendance reward or penalty.
- The event summary shows which sites can still be reached from the selected planet. Existing travel, storage, sharing and recall rules apply. Refuse new launches that cannot arrive before the end.
- At expiry, close dispatch, return miners with what they earned and turn outstanding flights home. Temporary fields do not enter the normal respawn queue, displace ordinary asteroids or change the regional belt timer.
- After downtime, resume only the portion of the event that remains. Skip missed waves, expire old ones and settle earned work through the actual end time.

## Variations after the pilot

| Event | Decision | Reuses |
| --- | --- | --- |
| Passing merchant | Sell the surplus now or preserve it for a build | A limited batch of [delivery contracts](02-contracts.md) |
| Pirate incursion | Fight an easy camp or scout a richer depot | [Outposts](04-pirates.md) with no forced raids |
| Comet trail | Follow successive fixed deposits across nearby systems | Meteor waves with a visible direction |
| Signal burst | Investigate several weak signals or commit to a guarded one | [Expeditions](03-signals.md) |

Keep real battle wrecks distinguishable from generated event scenery. Do not fabricate a player battle to explain a regional event.

## Acceptance checks

- Two players with different origins see the same sites and end time but different travel estimates. Joining halfway through can still make sense.
- A restart cannot duplicate a wave or restart a finished event. Empty systems do not accumulate sites.
- The last returning miner receives the correct cargo. Normal asteroid count and replacement schedules are unchanged after cleanup.
- A busy region remains readable at both zoom extremes and events can be found on a phone without relying on motion or color.
