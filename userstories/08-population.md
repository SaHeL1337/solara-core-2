# 08 · Growing colonies and replacing crews

**Design experiment.** As a commander preparing an attack, I want to decide how much of my population to commit to ships and how much to keep available for rebuilding.

## The decision to test

A colony has 100 unassigned residents and room for no more people. Its owner could build 100 more Fighters now or keep those residents available. If a battle costs 100 Fighters, the second commander can immediately order replacements. The first can start small as new residents arrive. Both still need materials and shipyard time.

This gives a reserve value without introducing a second fleet cap. Test the housing change and combat losses separately so we can tell which one improves play.

## First experiment · Housing fills over time

Keep one population figure in the resource bar, labeled **Available**. The detail panel explains where everyone is.

| Example after a housing upgrade | People |
| --- | ---: |
| Assigned to buildings, ships and queued orders | 4,700 |
| Available for new orders | 500 |
| Empty homes | 800 |
| Total capacity | 6,000 |

- A completed Housing Block adds 1,000 places. An initial 200 settlers arrive with it. Local growth and immigration fill the remaining 800. The first colony starts staffed so the opening moves still work.
- Try **10 + housing capacity ÷ 500 residents per minute**. At 6,000 capacity that is 22 per minute. Those 800 vacancies fill in about 36 minutes. At 20,000 capacity a colony gains 50 per minute. Use capacity as the scale so spending the last available resident never stops growth.
- Growth ends at full occupancy. Never bank growth while full. Accrue from elapsed server time with fractional progress. A planet with a single empty home at 22 per minute should fill it in roughly three seconds. No recurring birth jobs or population writes across idle empires.
- Queueing assigns residents immediately. It creates no empty homes. Dispatch, return, guard and stationing on a mission leave the crew assigned at the origin. A canceled order returns its unused crew immediately.
- A colony with no available residents and no empty homes needs housing. A colony with vacancies can wait. Housing itself requires no available residents.

In the example, show **500 available · +22/min**. On tap show **5,200 residents / 6,000 homes**, the assignments and the time to full occupancy. A 600-crew order should say **100 more residents in 4m 33s** if materials suffice. Show **Build Housing** only when waiting cannot cover the shortage.

## Second experiment · Consequences of fleet losses

Currently destroying ships releases their full crew cost immediately. Try making destroyed ships leave vacant homes at their origin instead. Surviving ships keep their crews. A consumed Colony Ship leaves 50 vacancies at its origin, with no second crew credit at its destination. Settlement has its own starting population.

Apply the same rule to battles, probes, planetary defense and wormhole losses. Never pause civilian growth during a siege. On conquest keep the residents already on the ground, clear destroyed home and away crews once, and release canceled orders as unassigned residents. Preserve the existing rules for fleets tied to a lost planet.

**Do not add a separate recovery countdown.** With 6,000 homes, 100 casualties and no reserve, the first replacement crew arrives in about three seconds. All 100 return through growth in about 4m 33s. Today a level 30 shipyard takes 11m 40s to build 100 Fighters. Crews can arrive while ships are being built. The main cost is losing the ability to commit the whole batch at once.

Manual orders must offer **Build available** with the exact quantity. Keep **Rebuild losses** and opted-in ship automation able to order partial batches as residents arrive. Do not silently shrink a confirmed order. If this mostly creates repeated clicks, retain growth for newly built homes and drop the casualty rule.

## Prerequisite · Reconcile existing colonies

The current sector creator sets 500 available and 1,000 capacity independent of starting assets. The development loadout alone uses 5,118 ship crew, including 100 Colony Ships. Establish one housing calculation for generated worlds, captures, templates and live planets before enabling growth.

Use 1,000 base places plus the completed housing contribution for the first test. Count cumulative building staffing, reserved orders, home ships and away ships exactly once. Audit old and seeded worlds before rollout. Preserve existing jobs and fleets. Where assignments exceed capacity, show overcapacity and stop new assignments until resolved. Never delete ships to force a migration.

## Acceptance checks

- Assigned residents plus available residents plus vacancies equal housing on every ordinary planet. A fully staffed planet cannot create new crews by queueing, dispatching or refreshing.
- Settle growth up to each housing completion, loss or assignment at its actual time. Offline recovery, concurrent orders, worker retries and frequent polling give the same result.
- Empire automation distinguishes a temporary crew shortage from full housing. Templates validate eventual capacity. No extra Housing Block is ordered solely because settlers are still arriving.
- Compare time to first useful order, idle shipyard minutes, repeated manual orders and defender recovery after a wipe. Test a new colony, a mature colony and a large empire. Keep the experiment only if maintaining reserves changes decisions.
