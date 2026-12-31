# Chronicle

Apply [chronicle.sql](../../../prisma/chronicle.sql) once to an existing universe before starting the new game services. A new database uses the Prisma schema. The archive begins with live settlements. It never imports private messages.

## Settlement

- Record events in the transaction that resolves combat, advances a siege or seals a wormhole. Existing arrival claims and planet, site and rift locks serialize settlement. The unique step key also prevents a duplicate movement from adding losses twice.
- Keep the report ID independent of the source rows. A planet, fleet, wormhole, siege or private message can disappear. Names, public profile keys, coordinates and material values are snapshots.
- Capture the original hull counts before the game modifies inventories. Combat survivor arrays match the original rows. Ship losses are priced through the same catalogue as highscores. A deployed Colony Ship survives the combat calculation. Its consumption on landing is excluded from destruction. Ships destroyed on capture are recorded separately from combat losses.
- A raid extends a private campaign for another 15 minutes. A synchronized wave checks its first wing before using the time window. A successful invasion attaches its siege ID and removes the publication deadline. Relief fleets fight on the original defender's side. Only closing the siege restores the deadline.
- Store only safe display data in step details. The origin ID is used to count distinct attacking planets and never returned. Keep every public read behind authentication and the publication check, including aggregates, badges and profile records.

## Reading the archive

The timeline is a selection of the last seven days of published results. The relative thresholds and daily quotas are in [read.ts](read.ts). They change which stories appear, never the stored results. Near me selects the viewer's current planets and uses a 30 ly radius. The recap uses the previous presence timestamp after a gap of 15 minutes. It counts newly published events, including those omitted from the timeline.

Hall of Fame periods use resolution time. Each category keeps ten reports. The current all-time boards determine medals on reports and profiles. Profile honors count distinct reports. Victories and raids credit the winning side and raider respectively. A shared record for battle size or siege size acknowledges both sides. Wormhole records include everyone who contributed work.

For a new event type, add a writer in [archive.ts](archive.ts), then update the projections, headline policy, profile attribution and wiki. Exercise the real settlement path, duplicate processing, delayed visibility, private fields and the browser journey. The test suite creates and clears its own isolated database.
