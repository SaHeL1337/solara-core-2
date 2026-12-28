# 09 · Power, pollution and planetary character

**Design experiment.** As a colony owner, I want the local star and terrain to influence how I develop a planet, and I want to see the landscape recover when I invest in cleaner power.

## First playable choice

A mine upgrade will raise grid demand from 90 to 120 MW. The colony produces 100 MW. The player can accept lower output, build a cheap thermal generator now, or save for a clean installation that suits this planet.

Show the consequence on the upgrade itself, including net changes to the other two resources. Use the existing Production breakdown for the arithmetic. The player can review this without opening a separate management screen.

| Source | Reason to choose it | Trade-off |
| --- | --- | --- |
| Thermal | Cheap, dependable power on any world | Raises local pollution while supplying the grid |
| Solar | Strong on well-lit orbits, clean | Higher construction cost, output depends on the system |
| Geothermal | Reliable clean alternative on dim worlds, strongest on volcanic terrain | More expensive where heat is hard to reach |

Start with thermal and solar plus a guaranteed clean alternative for dim systems. Each installation is a permanent colony upgrade. Supply comes from completed levels. No fuel inventory, daily upkeep payment or manual switching schedule.

## Grid rules

- Give starting colonies enough dependable power to run their initial economy plus a few upgrades. Preview existing planets before rollout and provide equivalent starting infrastructure. Avoid a surprise production cut at login.
- Only completed mines and isotope collectors draw grid power in the pilot. Construction previews the future load. Housing, power construction, shipyards, planetary defense, trading and fleet launches remain functional.
- Use total installed mine demand, independent of whether storage is currently full. This keeps the forecast stable as stocks change. Scale demand with mine development and show the next level's marginal cost.
- Try an output factor equal to supply divided by demand, limited to 75–100%. Zero demand means full efficiency. At 100 MW supply and 120 MW demand each producer runs at 83.3%. No stockpile of spendable electricity and no blackout that prevents recovery.
- Dispatch clean power first. Thermal covers only the shortfall up to its installed capacity. A clean upgrade can retire the smoke from an existing plant without demolition or a new toggle.
- Apply grid efficiency after current class and technology bonuses. Show the absolute hourly change under each resource. Preview net output before confirming any upgrade that reduces another material's rate.

## Pollution should be reversible

Try a local pollution value from 0 to 100. Its target is the percentage of delivered power supplied by thermal generation, or zero when idle. Move toward that target by ten points per hour. Sustained pollution approaches a stable level even while the player is away. Switching to clean supply gradually restores the landscape without a repair order.

For example, 75 MW clean plus 25 MW thermal tends toward 25 pollution. Replacing the thermal share with solar takes an existing pollution level of 25 back to zero in 2½ hours. Show **Clearing · clean in 2h 30m**.

Give a fully clean planet up to 5% additional mine output, fading linearly to zero at 100 pollution. Start new colonies clean. This creates a long-term payoff even after power demand is met. Keep population, defense and construction speed independent so a damaged economy can recover. Test the reward separately from the supply limit.

Make care visible. Thermal stacks emit smoke only under load. Haze softens distant terrain. Clear water, ice, vegetation or a sharper skyline return as the air clears. Preserve the planet's type and recognizable buildings. A compact mobile detail shows the same trend without relying on the desktop scene.

## What makes a location interesting

Use the existing stellar class and fixed distance to the star for a modest, visible solar modifier. Start with a combined range of 85–115% relative to standard output. Give volcanic worlds a geothermal advantage. Show expected output and construction cost when scouting a planet. Keep a viable clean route everywhere, including legacy systems with no star. Normalize starting conditions so a random spawn cannot lose the opening race.

**Day and night** can start as a deterministic visual cycle. Windows light up, shadows shift and panels track the sun. Model solar with its full-cycle average. Two players checking at different times get identical long-run production. Test functional batteries only if they introduce a worthwhile design choice.

**Solar flares** can be a later [regional event](06-events.md). For example, a forecast ten-minute solar surge lets the grid burn less thermal power automatically. Show the benefit in the breakdown and settle precisely across both time boundaries. Avoid surprise outages while a player is asleep.

## Empire play and acceptance checks

- A construction plan can prefer **Cheapest**, **Clean** or **Balanced** power. Preview suggested installations before turning on automation. Empire lists exceptions such as sustained shortages. No planet requires a daily visit.
- The same server calculation drives previews, dashboard totals, offline stock, trading, orders and Empire. Integrate changes over elapsed time, splitting at completed upgrades, pollution targets and event boundaries. Applying the final rate to the whole offline interval would give incorrect stock.
- A full store, exhausted workforce or power shortage cannot permanently prevent building a generator. Include a starter power option with no workforce prerequisite. Existing sources continue running during conquest and survive ownership changes.
- A solar upgrade that covers demand stops thermal emissions. A second clean upgrade beyond that gives no extra output. The preview makes this clear.
- Compare two identical colonies on different stars. At least one worthwhile build choice should change. If every planet uses the same optimal ratio, simplify the system before introducing more generators.
