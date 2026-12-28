# 02 · Independent contracts

**As a new commander with surplus titanium and little isotope, I want to earn Flux by doing a useful job with what I have.**

## First release

Open **Trading → Contracts** from the first Trading Hub. Show up to three nearby requests. Each card fits a phone screen and shows the requested goods, issuer, destination, round-trip time, reward, remaining availability and latest departure. Selecting a card opens a prefilled [freight preview](01-freight.md). There is no separate acceptance step that can lock a job without sending anything.

Independent stations issue requests at stable system landmarks. Use a station waypoint offset from the star, with no new persistent map object or combat target. Display the route only during preview and travel.

> **Replacement plating · Vega station**
> Deliver 6,000 titanium and 2,000 silicate. Earn 2 Flux on arrival.
> Delivery in 48 seconds · Cargo available again in 1 minute 36 seconds.

This offer fits a level 1 hub. It pays less Flux per total unit than the standard exchange, but needs no isotope. Show that trade-off in the preview. Keep the existing exchange immediate and predictable.

## Availability and settlement

- Give each early commander one small offer others cannot exhaust. Refresh it on a rolling interval independent of logins or planet count. Keep the other offers regional and shared, with a limited number of identical loads. One active load per commander per offer.
- Only show feasible jobs by default. Explain shortages, a busy hub or a missed departure window when viewing all jobs. No penalties for ignoring them.
- Reserve a load, debit stock and book freight together. Require arrival by the deadline, including equality. A reservation is honored when the worker processes an on-time arrival late. A stale card cannot launch a losing trip.
- At arrival the station consumes the shipment and credits Flux once. Cargo capacity returns on the normal empty return leg. No player stockpile receives these goods.
- Recall before delivery forfeits the reward. Reopen the load if time remains. Apply normal freight rules on conquest. A failed delivery never mints Flux.
- Show a receipt in Trading with the cargo, reward and destination. Record newly issued Flux under Contracts. Track total issuance per active player against ordinary exchanges.

## Later job types

| Request | Qualifying action | Guardrail |
| --- | --- | --- |
| Survey | Scan a named signal | Only the first new report after accepting counts |
| Patrol | Defeat a designated pirate outpost | If a rival clears it first, release the job with no penalty |
| Recovery | Deliver recovered wreck materials | Count goods actually delivered from a qualifying trip once |

Keep these optional until their activities exist. No player bounties, new reputation currency or required daily chain.

## Acceptance checks

- A player with only one planet and a level 1 hub can complete the example without building a ship.
- Two players claim the final shared load simultaneously. One launches and the other keeps every resource and cargo slot.
- A restart between outbound arrival and return cannot pay twice. An expired unclaimed job vanishes without an inbox notification.
