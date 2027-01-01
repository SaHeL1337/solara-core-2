# 07 · Player market

**First draft implemented.** See the [market guide](../frontend/src/wiki/articles/trading.md#market). As a commander with surplus titanium, I want to offer it for silicate, isotope or Flux and let a neighbour accept while I am offline. As a buyer, I want to see the exact exchange and arrival time for my selected planet before committing.

## One offer, one click

Open **Trading → Market** on a planet with a Trading Hub. The player chooses **I give**, **I want** and **Max delivery time**. Each side is a positive whole amount of one different good. Default to two materials. Either side can be Flux. Use the same board for supply and demand.

> **Mira offers 1,000 titanium for 900 silicate**
>
> You send 900 silicate · You receive 1,000 titanium
>
> Delivery in 3m 30s · Your cargo space returns in 7m
>
> **Send 900 silicate**

This example uses planets 12 light years apart. One click accepts the selected portion and dispatches both convoys. A listing stays open until filled, withdrawn or invalidated. No expiry timer, auto-renewal, bidding, private deals or long-term contracts.

- Show all offers within the poster's time limit from the selected planet. Filter by what I need, what I can give and maximum wait. Sort comparable offers by price per 1,000 or soonest delivery. Show an unavailable action with a reason if stock, capacity or room is missing.
- From a blocked building or ship order, **Find supplies** filters by the missing material. Show local production time and any faster [own-planet freight](01-freight.md) option beside the market.
- Show the public commander name, terms and route time. Accepted receipts include planet names. Keep other stock, balances, production and convoys private.
- Keep the existing [Flux exchange](../frontend/src/wiki/articles/trading.md#exchange-rate) one-way. Only the exchange and other established rewards issue Flux. A player trade moves existing Flux. A commander with no neighbours can still progress.

## Capacity is the cost of leaving an offer open

Use one shared cargo allowance per planet. A level 1 hub has 10,000 total cargo space. Listing 1,000 titanium leaves 9,000 for any combination of trade and internal freight. Leave the five-minute Flux exchange slots independent.

- Each planet commits only what it sends. Reserve the poster's outgoing goods and cargo space immediately. At acceptance, convert that reservation to a trip without charging twice. The other planet commits its own goods and cargo then. In the example the hubs commit 1,000 and 900 respectively. Each commitment lasts through the empty return.
- Reserved stock stays in local storage, counts against the cap and remains lootable. Building, exchanging and automatic freight must leave it alone. Before resolving loot, cancel material listings and expose the released stock to the raid.
- Posting Flux reserves it from the global spendable balance. Flux travels electronically and consumes no cargo. Only the material supplier dispatches a convoy. Anchor every offer to a planet and limit open listings per commander, including Flux bids.
- Keep incoming room available for production until acceptance. Only quote portions that fit both planets. Pause the listing while none fit at the seller. Let the owner withdraw at any time before acceptance to free remaining commitments immediately. Close open offers on siege or ownership change.

## Prices follow demand

Use broad limits to rule out disguised gifts. Players choose prices inside the range. Show the valid minimum and maximum beside the amount field. Never suggest the midpoint as an official price or offer a guaranteed buyer.

For the first test, value a material as its quantity divided by its unmodified base mine output. First Light uses 400 titanium, 270 silicate and 160 isotope. Equal-level mine growth cancels. Ignore player bonuses and local specialisation. Value one Flux as the sum of those values for its exchange recipe of 1,000 of each material.

Allow either side to be worth **half to twice** the other. Compare unrounded values, inclusive, using exact arithmetic on the server. Round the displayed minimum up and maximum down.

| I give | I want | Allowed amount |
| --- | --- | ---: |
| 1,000 titanium | Silicate | 338–1,350 |
| 1,000 titanium | Isotope | 200–800 |
| 1 Flux | Isotope | 997–3,985 |

A price band alone cannot stop repeated one-sided transfers. Reject self-trades across planets, rate-limit listings and retain settled orders for later review. Future moderation work could flag repeated trades near the limits and circular traffic for review. Watch fresh accounts moving their starter Flux. Keep market turnover out of earned Flux, mining, raid loot and high scores. Review how often legitimate orders hit the bounds before tightening them.

## Freight speed and reach

Use [one calculation](../frontend/src/wiki/articles/trading.md#transport) for manual freight, automatic balancing and player trade. Each leg takes 30 seconds for handling plus 15 seconds per light year, rounded up. High-Speed Freight follows Automated Freight and halves the flight portion. Its initial price is 180 Flux and its research time is six hours.

| Distance | Normal one way | Researched one way |
| --- | ---: | ---: |
| 12 light years | 3m 30s | 2m |
| 120 light years | 30m 30s | 15m 30s |
| 270 light years | 68m | 34m 15s |

Default to a one-hour delivery limit. For swaps use the slower arrival for visibility and settlement. The faster convoy waits to unload, then returns at its own speed. For Flux trades use the only physical trip. Include offers exactly at the limit. Recheck on acceptance and freeze trip times at dispatch.

## Both sides settle together

1. Lock both planets, balances and the versioned listing. Recheck terms, range, ownership periods, siege state, reserved goods, free stock, capacity and room including existing inbound cargo. If a quote changed, refresh it without dispatching.
2. In one transaction close the offer, debit outgoing goods, book round trips, hold any Flux and reserve incoming room at both planets for the accepted quantities. No recalls. All production and delivery paths must respect reserved room without deleting existing stock.
3. At the agreed arrival, credit both sides together. Release incoming reservations and any held payment. Civilian cargo capacity frees on each return. Show both players the same receipt and return times.
4. If either planet falls before settlement, cancel both deliveries. Refund held Flux to its original owner. Return surviving cargo under normal freight and overflow rules. Apply normal origin-loss rules to cargo from a fallen planet. Recapture cannot revive an old deal. Ownership changes after settlement leave the completed exchange intact.

## Why trade at different stages?

- **First planet.** A neighbour has more isotope than they can use but little titanium. Selling isotope earns them Flux without spending titanium. The buyer can finish a build sooner. Keep small lots practical for a level 1 hub.
- **Growing empire.** If individual planet bonuses arrive, an isotope-rich world can supply several nearby shipyards. Let players learn which goods sell locally before they decide which mines to develop.
- **Mature empire.** Production can converge while spending diverges. Fleet losses, new colonies and a campaign far from home create bursts of demand. A quiet, self-sufficient empire may go weeks without buying anything. That is fine.

Consider two developed planets with the same mines. These are current ship recipes, excluding crew.

| Replacement order | Titanium | Silicate | Isotope |
| --- | ---: | ---: | ---: |
| 10 Battleships | 30,000 | 15,000 | 5,000 |
| 10 Bulwarks | 12,000 | 24,000 | 4,000 |

The Battleship builder could sell spare silicate and buy titanium. The Bulwark builder has the opposite incentive. At level 40, equal mines produce about 75,553 titanium, 50,998 silicate and 30,221 isotope per hour before bonuses. Test which resource actually runs short. Isotope being the slowest to produce does not guarantee demand for it.

## Starter suppliers

The worker checks for up to 24 open NPC offers every ten minutes. It prioritises eligible hubs near players. Each NPC uses real stock or Flux and follows ordinary reservations. Allow at most one open offer per NPC planet, with at least 30 minutes between postings there. A future autonomous NPC economy can replace the listing choices in `backend/src/modules/npcs/market.ts` without changing settlement.

## Acceptance checks and playtest

- Two level 1 hubs complete the example while the poster is offline. At 210 seconds both receive their purchases. At 420 seconds both regain their full cargo allowance. No Flux is needed.
- Two players accept the same listing while its owner tries to cancel. Exactly one action succeeds. Worker retries never duplicate a charge, delivery, release or refund.
- A raid can take listed goods. Automatic balancing cannot spend them. A mine filling otherwise free space during transit cannot displace an accepted trade.
- Test both directions of a Flux trade. Only one convoy launches. Total Flux across both balances and held payments remains constant, including after conquest.
- Verify both price endpoints, one unit beyond each, mixed-speed hubs and a route exactly at the time limit. Research completing during a trip affects future trips only.
- Measure time to first fill, unfilled demand by material, prices near the limits, time saved versus local production or internal freight and participation by one-planet players. Compare the share of cargo committed to market trades versus internal transfers. Tune that limit before adding more mechanics.
