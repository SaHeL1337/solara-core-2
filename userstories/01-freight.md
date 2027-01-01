# 01 · Trading Hub freight

**First draft implemented.** See the [player guide](../frontend/src/wiki/articles/trading.md#transport) and [deployment notes](../backend/prisma/empire.md#adding-freight-to-an-existing-empire-deployment). The pilot limits each automatic sender to one combined trip per check. Automated Freight follows Regional Management. The [player market](07-player-trade.md) shares this cargo space. Independent contracts are still a proposal.

**As a commander, I want to send resources to a colony that needs them, even if it has no functioning mines or Trading Hub yet.**

## Send a shipment

Open **Trading → Transport** or select **Send resources** on an owned planet. Pick a source and destination, then enter titanium, silicate and isotope. Show both stockpiles, free room by material, available cargo space, arrival time and when freight capacity comes back. Offer **Fill remaining space** and **Fund next upgrade**. The latter uses only the missing materials after inbound shipments.

The Trading Hub operates civilian freight. It needs no ships, population, queue or fuel. Only the sending planet needs a hub. Keep the existing five-minute Flux exchange capacity separate. Freight, player sales and deliveries to contracts share one cargo allowance at the source.

| Hub level | Proposed cargo space |
| --- | ---: |
| 0 | 0 |
| 1 | 10,000 |
| 5 | 74,000 |
| 10 | 260,000 |
| 20 | 1,867,000 |
| 40 | 73,439,000 |

Use 50,000 × (1.2 raised to the hub level − 1), rounded to the nearest thousand. The curve follows mine growth. Each unit of any material occupies one unit of cargo. Split capacity across shipments freely. Start with 30 seconds for loading plus 15 seconds per light year rounded up, then the same duration for the empty return. Tune throughput against real stock levels.

A level 5 hub sends 40,000 titanium and 12,000 silicate over 15 light years. The colony gets the goods after 4m 15s. The source has 22,000 capacity left until the convoy returns at 8m 30s. A hub upgrade increases the total immediately without shortening active trips.

## Delivery rules

- On dispatch, debit the materials and occupy capacity atomically. Reject an empty shipment, a self-transfer, insufficient stock or an overbooked route. Never send a smaller amount without confirmation.
- Show inbound amounts in forecasts and subtract them when quoting new shipments. Production continues normally. At arrival, unload what fits by material and send excess home. Show the return preview and warn that excess beyond home storage on return will be lost.
- A recall before delivery turns the convoy around for the elapsed travel time. No instant refund. After delivery the empty return is automatic. No interception in the first version.
- Block new exports from a planet under active siege. Allow imports to help a defender. Cancel undelivered own-planet freight on loss of origin, consistent with the planet's fleets. Loss of destination causes a return. Bind each leg to the original ownership period so recapture cannot revive an old shipment.
- Show outbound, unloading result, returning and available again in Trading. Link ongoing shipments from Overview. Group routine returns and report exceptions with the reason and actual amounts.

## Optional automatic balancing

**As a player with many planets, I want surplus to feed construction elsewhere without draining a stockpile I am saving.**

Start disabled. In Empire, select a group and choose which planets may send, receive or do both. Preview the next expected transfers before enabling. Use one policy per planet and restrict transfers to its assigned group. Provide a global pause and a per-planet override.

1. After local construction and ship orders, check due groups about once a minute. Reserve the next planned upgrade's cost for each material. Above 90% full, retain at least 75% of storage. Otherwise, share up to 10% of current stock, capped at half the positive difference from the receiver's forecast stock. Wait for automatic outbound deliveries of that material to arrive before sharing another 10%. Do not spend the same stock twice.
2. Prefer colonies blocked on materials for their next build, then receivers under 50%. Refill to 70% or the cost of the blocked build, whichever is higher, up to the storage limit. Include expected production and inbound cargo at arrival. Skip orders that require more storage than the colony has. Prefer short trips among equally needy colonies.
3. Leave 25% of hub capacity for manual use. Combine materials on the same route. Prevent opposite transfers of the same material and avoid tiny repeated trips. Stop when every eligible receiver is supplied.
4. Show the last shipment, next check and a specific reason for waiting, such as “No receiver below 50%”, “Reserved for Storage 12” or “Cargo returns in 42s”. Disabling the policy leaves trips already dispatched intact.

Use a shortlist of nearby receivers per group and material instead of comparing every planet with every other planet each tick. Recheck under lock before dispatch. Clear the policy on conquest.

## Acceptance checks

- A zero-stock colony can receive the materials for its first mines. The sender's Flux exchange slots, population and military fleet remain unchanged.
- Two simultaneous requests for the last cargo space allow only one dispatch. A retry of that order returns the existing shipment.
- If only titanium fits, deliver titanium and return the other materials exactly once. Reloading mid-flight preserves the original times.
- Two senders targeting the same deficit cannot both fill it. A full group generates no traffic. A player with 1,000 planets can preview grouped results without loading every route into the browser.
