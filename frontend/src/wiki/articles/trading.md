# Trading and transport

Trading converts local resources into empire-wide Flux. Your balance rises immediately. The timer shows when the Trading Hub can handle another order.

## Exchange rate

**1 Flux costs 1,000 titanium, 1,000 silicate and 1,000 isotope.** Every exchange uses all three resources from the same planet. Surplus titanium cannot cover missing isotope.

A planet with 8,000 titanium, 4,500 silicate and 2,700 isotope can exchange at most 2 Flux, even with an empty level 2 hub.

## Capacity

Each Trading Hub level provides 5 Flux of capacity. Each order occupies its share for five minutes. A level 2 hub can exchange 7 Flux now and another 3 immediately. The first 7 slots return five minutes after the first order.

## Multiple planets

Trading calculates each planet separately. A multi-planet exchange adds the proceeds to one balance without moving materials between planets. [Research](research.md) can spend that balance from anywhere.

## Transport

Open **Trading → Transport** or choose **Send resources** on an owned planet on the map. Only the sending planet needs a Trading Hub. Freight uses no ships, population, fuel or Flux slots. A level 1 hub has 10,000 cargo space, level 5 has 74,000 and level 10 has 260,000. Each material takes one space per unit.

Select both planets and enter your amounts. **Max** fills one material. **Fill remaining space** uses the remaining cargo space in the order shown. When the destination has an assigned [construction plan](management.md#administration), the **Fund** button targets missing materials for its next upgrade. These shortcuts account for inbound shipments and estimate storage room after production. Review the amounts before sending.

Each leg takes 30 seconds plus one second per light year, rounded up. Materials leave immediately. The cargo space stays busy until the return leg ends. Before arrival, **Recall** turns the convoy around for the time already traveled. Check active trips and recent delivery receipts on the Transport tab.

Full storage sends excess materials back. Any returned cargo that no longer fits at home is lost. A planet under siege can receive supplies but cannot dispatch. If the destination falls before delivery, the cargo returns. Losing the origin destroys its convoys and any goods still aboard.

## Automatic balancing

After Regional Management, research **Automated Freight**. It starts off. In **Empire → Trading**, select planets and choose **Manage selected → Automatic freight**. Preview the expected trips before saving. Choose send only, receive only or both. Participants must share the same freight pool. Use the empire pool or a group all selected planets belong to. Assign each role separately if you want dedicated suppliers.

Each check runs about once a minute while online or offline. For each material, a sender above 90% keeps at least 75% of storage and reserves enough for its next planned upgrade. A quarter of its cargo space stays available for manual dispatches. Each sender can make one combined trip per check.

Nearby colonies short of their next planned upgrade take priority. Other materials below 50% are topped up toward 70%, accounting for inbound cargo and production during the trip. The preview is an estimate. Orders and stock changes can affect the next check.

Open **Trading → Transport** to see a planet's role and last check, change one setting or pause all automatic freight. Existing shipments finish even when paused. Conquest clears the captured planet's settings.
