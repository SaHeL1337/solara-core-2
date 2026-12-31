# Empire management

Open Empire to manage multiple colonies. Your planets keep their own stockpiles, housing, fleets and queues. Flux, research and colony licenses are shared.

## Colony licenses

Your first planet includes one license. Buy more with [Flux](trading.md) from Empire or the conquest planner. Each purchase is permanent. The next price depends on licenses already owned, including unused licenses.

Colonizing or conquering reserves one free license on dispatch. That reservation lasts through the siege. Victory changes the reservation into an occupied license. Defeat, withdrawal or losing a planet frees a license. Supporting another player and reinforcing an existing siege need none. The [Colony Ship](conquest.md) is still expendable.

## Overview

Filter by name, coordinates, template, group or status. Click a heading to sort. Storage shows the fullest material and housing shows the occupied share. Click a planet name to open its dashboard or its coordinates to see the map. Selecting a building level opens an upgrade preview.

Select planets with the checkboxes, then choose **Manage selected**. The header checkbox selects a page. **Select all** includes every matching planet across pages. Review local costs and skipped planets before confirming. Use **Exchange for Flux** to exchange local stock, or **Automatic freight** to [balance resources between planets](trading.md#automatic-balancing).

## Tags

Create groups with colored tags. A planet can belong to several groups, such as a region and a military role. Assign tags from Empire or the [map](map.md). Use them to narrow bulk orders and fleet origins.

## Templates

A template defines construction order and fleet targets. Use Basic Outpost or Industrial Core as supplied, or choose **Customize** to save an editable copy. When building a plan from scratch, start with housing for your workers. A single matching tag can supply a template. A direct assignment takes priority and resolves conflicting tags. Reassigning turns automation off.

**Basic Outpost** grows into a fully developed colony. It starts all three resource buildings, unlocks a small shipyard and prioritizes mining through level 40. Storage and housing can move forward when the next step cannot fit. After the mines reach their caps, the plan finishes the other buildings. Its fleet target stays at five Miners and two Fighters.

**Queue next upgrade** skips levels already built or queued. If the next step cannot be paid for locally, that planet waits. **Fill construction queues** follows the plan until all [construction slots](buildings.md) are full or the next order is blocked.

**Rebuild losses** counts ships at home, on missions and in production. It orders the missing ships that local resources and free housing allow. It cannot transfer ships. A siege pauses the shipyard.

## Administration

Construction Planning unlocks filling queues. Each [Construction Queue project](research.md#construction-queues) adds a waiting slot. Automated Construction and Fleet Replenishment unlock separate switches under Manage selected. Regional Management lets you enable them for a group.

The Empire overview shows completed levels against the template total. When the queue is empty, the Construction column shows the next upgrade and what it needs, or **Plan complete**.

Automation checks roughly once a minute, including while offline. It pins the current template and follows subsequent edits. Construction has priority. It spends local materials and population only. Turn off both switches to stop new orders. Losing a planet clears its tags, automation and plan.

## Messages

**Inbox** shows defense alerts, combat and scan reports, discoveries and expedition results. It also tells you when someone accepts your offer, cargo goes missing or miners come home empty. Only inbox messages count toward the unread badge.

**Activity log** keeps routine deliveries, offers you accepted, belt sightings, mine rewards and research unlocks. Building and shipyard queues finish silently. Check **Planet activity** on the dashboard for the next order.

Use **Browse** to see unread mail, all messages or a topic across both views. Choose **Older messages** to go further back. Opening a report marks it read. **Mark folder read** covers older pages too.

Select coordinates to visit the map or a linked commander to open their profile. Reports show what happened at the time. For live threats and deadlines, check your dashboard, [conquest](conquest.md) or [wormhole](wormholes.md).

- **Empire defense** collects detected probes, attacks on your colonies and siege updates. An unidentified scanner stays anonymous.
- **Combat** shows what each side brought, lost and had left. A cancelled attack gets a notice explaining why the ships turned back.
- **Market** records the agreement for both commanders and the final delivery or interruption. **Transport** covers manual deliveries, diverted cargo and losses. Successful automatic shipments stay in [Transport](trading.md#transport).
- **Mining** shows cargo stored at home, overflow and any discovery Flux.
- **Progress** lists completed research and its benefits.
