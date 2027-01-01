# Trading and transport

Use **Flux exchange** to convert local resources into empire-wide Flux, **Market** to trade with neighbours, and **Transport** to supply your own planets.

## Exchange rate

**1 Flux costs 1,000 titanium, 1,000 silicate and 1,000 isotope.** Every exchange uses all three resources from the same planet. Surplus titanium cannot cover missing isotope.

A planet with 8,000 titanium, 4,500 silicate and 2,700 isotope can exchange at most 2 Flux, even with an empty level 2 hub.

## Capacity

Each Trading Hub level provides 5 Flux of capacity. Each order occupies its share for five minutes. A level 2 hub can exchange 7 Flux now and another 3 immediately. The first 7 slots return five minutes after the first order.

## Multiple planets

Trading calculates each planet separately. A multi-planet exchange adds the proceeds to one balance without moving materials between planets. [Research](research.md) can spend that balance from anywhere.

## Market

Open **Trading → Market** on the planet you want to trade from. Both planets need a Trading Hub. Offers come from real inventories, including those of [bot commanders](map.md). Filter by what you want to **receive**, what you can **give**, and how long you can wait. The clock shows delivery time. The truck shows time until your cargo space returns.

**Buying.** Each row shows what you receive and what you give. Press **Give** to accept those amounts immediately. If you have less stock or free cargo than the full offer requires, the row shows the largest portion you can take. When you arrive from a shortage link, it suggests just enough to cover the shortage if possible.

**Change amount** opens a slider. The shortcuts choose a share of your maximum. Prices update as you move the slider. Only whole quantities are offered, so tiny trades and single-Flux offers may have just one option. Both convoys leave together. The slower convoy sets the delivery time, then each convoy returns at its own speed. Accepted trades cannot be recalled.

**Selling.** Choose **New offer**, enter how much to sell and choose what you want. The suggested price follows equal-level mine output. You can edit the amount or choose **10% cheaper** to ask for less. The maximum delivery time controls who can see your offer. Listings stay open offline. You can have up to 20 across your empire.

For example, list 5,000 isotope for 13,000 titanium. A buyer can take 400 isotope for 1,040 titanium. The remaining 4,600 isotope stays listed for 11,960 titanium. **Your trades** shows the amount sold and each delivery. **Withdraw** releases only the unsold portion.

- Listing goods sets aside the goods and their cargo space. Listed materials remain in local storage until they leave. Your mines can keep filling the material you requested.
- **Incoming goods never reserve storage.** You can trade with full tanks. What fits is stored on arrival and the rest is lost. Each side pays the full agreed amount. Check your delivery report for any loss.
- Hover, focus or tap the **yellow warning triangle** in trade or fleet activity to see the planet and materials at risk. Estimates include current mine production and earlier known deliveries. For open offers the warning compares a full sale with space available now. Spend or ship resources before arrival to make room.
- You can give or request whole Flux instead of a second material. Flux is held until delivery and needs no cargo space. This transfers existing Flux between players and does not increase **Flux earned**.
- The allowed price range uses the relative output of equal-level mines before bonuses. The exchange recipe sets the reference value of Flux. Each side must be worth between half and twice the other. For 1,000 titanium you can request 338 to 1,350 silicate.
- A successful raid can take listed materials and closes those listings. A siege closes all open offers on that planet. If a planet falls before delivery, the trade fails, held Flux is refunded and the surviving convoy returns with its goods. Cargo from the lost planet is destroyed.

## Transport

Open **Trading → Transport** or choose **Send resources** on an owned planet on the map. Only the sending planet needs a Trading Hub. Freight uses no ships, population, fuel or Flux slots. A level 1 hub has 10,000 cargo space, level 5 has 74,000 and level 10 has 260,000. Each material takes one space per unit.

Select both planets and enter your amounts. **Max** fills one material. **Fill remaining space** uses the remaining cargo space in the order shown. When the destination has an assigned [construction plan](management.md#administration), the **Fund** button targets missing materials for its next upgrade. These shortcuts account for inbound shipments and estimate storage room after production. Review the amounts before sending.

Market convoys, manual transfers and automatic balancing share the same cargo space and speed. A level 1 hub listing 1,000 titanium has 9,000 cargo space left. The exchange slots above are independent.

Each leg takes 30 seconds for handling plus 15 seconds per light year, rounded up. At 120 light years, delivery takes 30m 30s and your cargo space returns after 61 minutes. [High-Speed Freight](research.md#administration) halves the flight portion of each new trip. The same delivery then takes 15m 30s.

On manual transfers, materials leave immediately. The cargo space stays busy until the return leg ends. Before arrival, **Recall** turns the convoy around for the time already traveled. Check active trips and recent delivery receipts on the Transport tab.

Full storage sends excess materials back. Any returned cargo that no longer fits at home is lost. A planet under siege can receive supplies but cannot dispatch. If the destination falls before delivery, the cargo returns. Losing the origin destroys its convoys and any goods still aboard.

## Automatic balancing

After Regional Management, research **Automated Freight**. It starts off. In **Empire → Trading**, select planets and choose **Manage selected → Automatic freight**. Preview the expected trips before saving. Choose send only, receive only or both. Participants must share the same freight pool. Use the empire pool or a group all selected planets belong to. Assign each role separately if you want dedicated suppliers.

Each check runs about once a minute while online or offline. Senders reserve materials for their next planned upgrade before sharing stock. Above 90% full, a sender can export down to 75% of storage for that material. A quarter of its cargo space stays available for manual dispatches. Each sender can make one combined trip per check.

At or below 90%, a sender can share up to 10% of its current stock of each material. It sends at most half the difference between its stock and the receiver’s expected stock at arrival. For example, a planet with 6,000 titanium can send 600 to an empty colony or 100 to one expecting to have 5,800. It waits for automatic deliveries of that material to arrive before sharing more.

Nearby colonies short of their next planned upgrade take priority. Other materials below 50% are topped up toward 70%, accounting for inbound cargo and production during the trip. The preview is an estimate. Orders and stock changes can affect the next check.

Open **Trading → Transport** to see a planet's role and last check, change one setting or pause all automatic freight. Existing shipments finish even when paused. Conquest clears the captured planet's settings.
