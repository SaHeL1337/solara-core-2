# Regional rivals

As an active commander I want a few neighbours who remember what I sent, make a second raid harder and sometimes find my home exposed while my Fighters are away. I should still be able to outgrow them.

## Plan for the current universe

1. Reconstruct the last three days of attacks from each pilot's own defensive reports. Match the public commander key across renames. Group waves against the same planet, favour recent repeated hits and ignore token attacks. Keep short emergency recovery separate from longer preparation. A commander waking after a long absence can still respond.
2. Set home garrison goals from actual enemy weapons, losses and the local economy. Keep Sentinels available to every class, favour available Bulwarks against light weapons, and preserve guards when launching raids. Let experienced pilots invest more in mature mines, ships and colonies, with the strongest changes for competitive pilots. Check costs, crew, queues, technology and existing orders.
3. Give known aggressors priority for reconnaissance during normal visits. Scout other neighbours opportunistically. Require fresh personal intelligence before striking, account for fleets that can return and compare loot with replacement costs. Evaluate fast Fighter runs and coordinated wings from safe colonies with Advanced Logistics. Limit repeat attempts, honour admin controls and skip protected targets.
4. Compare alternative casualty rules on the existing garrisons. Apply a minimum cost to overwhelming victories against armed, fortified planets through the shared resolver. Preserve battle winners, empty-world raids, civilian defenses, close battles, pirates, expeditions and rifts.
5. Show the evidence behind decisions in the admin journal. Explain the player-facing rules in the wiki. Test stale intelligence, ownership changes, bait, protection, class constraints, real dispatch and forecast parity. Deploy with a backup and check worker health. Retain all current accounts and orders.

## Combat comparison

The initial 24-hour sample included 11 successful player raids against seven bot commanders. Attackers lost 12,220 materials in those raids and destroyed 293,490. Only one defender recorded activity during the approach. No bot launched a probe or raid at that player.

We tested each force separately against the same 175 recorded home garrisons. The entries show median Fighter losses, followed by the 90th percentile. The factor multiplies the defenders' effective warship defense divided by attack power. Apply the result as a lower bound on the winning attacker's loss fraction only where Planetary Defense is present.

| Fighter force | Previous | 50% | 65% selected | 100% |
| --- | --- | --- | --- | --- |
| 50 | 7 / 37 | 7 / 37 | 7 / 37 | 10 / 37 |
| 100 | 5 / 26 | 5 / 26 | 6 / 26 | 9 / 31 |
| 456 | 2 / 12 | 5 / 15 | 6 / 20 | 9 / 30 |

The 65% setting keeps the 50-Fighter median and increases the cost of hitting the strongest garrisons with an oversized wing. The 456-Fighter force still wins all 175 individual battles in this snapshot. The test in `backend/src/modules/combat/engine.test.ts` replays the force and garrison of the largest occupied-world raid. The remaining question is whether pilots can build enough defenses over time to make some targets unprofitable.

## Playtest

After 24 and 72 hours compare occupied-world probes, raids and repeat victims, losses versus loot, and the strongest pilots' fleet growth. Inspect responses after an overnight absence, the share of attacks with surviving defenders and any repeated blocked orders. Check whether a large sortie leaves an interesting risk at home. If defenders spend indefinitely on guards or everyone piles onto the same player, reduce the response. No global catch-up multiplier, targeting by player status or changes to attendance.
