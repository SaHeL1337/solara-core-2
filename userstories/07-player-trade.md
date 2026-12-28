# 07 · Player trade through the Trading Hub

**As a player short of one material, I want to buy a shipment from a nearby commander for a clearly quoted amount of Flux.**

## Keep the first market small

Use **Trading → Market** with material, amount, travel time and price filters. Start with one fixed lot of one material for a whole number of Flux. No partial fills, bidding, unsolicited gifts, offline negotiations or anonymous orders against an unlimited central stockpile. Keep the direct Flux exchange available.

A seller offers 20,000 silicate for 9 Flux from a named planet. A buyer selects a receiving planet and sees the total cost, time to delivery and room remaining. On confirmation, the seller's hub dispatches the goods. The buyer needs no hub or fleet to receive them. Both see a receipt and can follow the same shipment.

## Listing and purchase

- A seller chooses a source, lot size, price and expiry. Show the hub capacity required and the minimum time it will be occupied. A listing is an offer only. It never removes materials from the planet or protects them from raids.
- Reserve nothing until purchase. Show at most one open listing per source and material initially. Hide unavailable offers. Show the seller why a listing is paused, with actions to edit or withdraw it.
- Publish only the seller's public name, origin, lot and terms. Never expose full stock, other convoys or the buyer's balance. Explain the origin disclosure before listing.
- On acceptance, lock and recheck the listing, ownership, local stock, seller's freight capacity, buyer's Flux and destination room. Reject self-trades, active sieges at either end, expired listings and stale prices. A failed purchase changes nothing.
- In one transaction mark the lot sold, debit seller stock, book the seller's round trip, hold the buyer's Flux and reserve destination space. No manual recall after acceptance. The seller cannot spend the payment until delivery.

## Guaranteed delivery or refund

Paid goods need a stronger guarantee than [own-planet freight](01-freight.md). Reserve the full incoming lot against the buyer's storage until settlement. Explain this in the storage detail before purchase. Free room must account for other incoming reservations. In the first release, require room for existing forecast inbound shipments too.

While the reservation exists, local production and other deliveries must respect the reduced free space for that material. Never delete existing stock. If a change would prevent atomic delivery, return the whole lot and refund the buyer. Do not ship player trade until every stock writer honors this rule.

| Event | Settlement |
| --- | --- |
| Delivery succeeds | Credit goods and release Flux to the seller together. Free the reservation. Capacity returns after the empty leg. |
| Buyer loses the planet before delivery | Release reserved space, refund the original buyer and send cargo home under normal overflow rules. |
| Seller loses the origin before delivery | Refund the buyer, release reserved space and apply normal origin-loss rules. The conqueror inherits no payment. |
| Either planet falls after delivery | Settlement stands. Delivered resources are ordinary local stock. |
| Worker retries or players go offline | Resume from the stored state. No second charge, delivery, payout or refund. |

Use an immutable transaction record linking the two participants, lot, freight trip, reservation and settlement. Bound listing rates, review extreme price transfers and keep market turnover separate from newly earned Flux. Start with small limits until playtests establish how easy it is to funnel resources between accounts.

## Acceptance checks

- Two buyers select the same offer. Exactly one pays and gets the shipment. The other sees that the lot sold.
- Spending the seller's stock or booking cargo after listing makes a stale purchase fail cleanly. The offer cannot shelter resources from combat.
- A mine fills the buyer's unreserved storage before arrival. The paid lot still fits. Failed settlement frees the space and restores the original Flux balance.
- Across buyer, seller and held payment, total Flux remains constant. A round trip between collaborators cannot generate Flux, raid points or mining credit.
