# Solara Core wiki

The player-facing system reference lives in [articles](articles). Read it directly in the repository or open `/wiki` in the game. The same Markdown feeds the game and the search index. Article text is public in frontend assets. Keep private development notes out of the articles.

Building articles use the lowercase, hyphenated building type as their slug. Register them in `buildingTopics` and keep the headings `Building stages` and `Levels and costs`. These sections load artwork from `buildingArt.ts` and live level data from `GET /api/buildings/reference/:type`. The artwork manifest in `src/lib/buildingModels.json` lists each completed model from level 1 through every ten levels and the cap. The wiki uses the same manifest as the colony. Keep the still and animated WebP files together so the viewer can switch when the user requests reduced motion. Maintain the metrics in `backend/src/modules/buildings/reference.ts` alongside the game formulas.

## Where to check the rules

| Articles | Implementation under backend/src |
| --- | --- |
| [Resources](articles/resources.md), [buildings](articles/buildings.md) | modules/resources/resourc.service.ts, modules/buildings, config/buildings.json |
| [Trading](articles/trading.md), [research](articles/research.md) | modules/trading, modules/techtree, config/game.json, config/techtree.json |
| [Ships](articles/ships.md), [fleet](articles/fleet.md) | config/balance/index.ts, config/ships.json, modules/ships, modules/fleet |
| [Map](articles/map.md), [mining](articles/mining.md), [scanning](articles/scanning.md) | modules/map, modules/scans, modules/jobs/job.service.ts |
| [Combat](articles/combat.md), [conquest](articles/conquest.md) | modules/combat, modules/jobs/job.service.ts, modules/conquest/progress.ts, modules/conquest/conquest.service.ts |
| [Wormholes](articles/wormholes.md) | modules/rifts/rules.ts, modules/rifts/events.ts |
| [Statistics](articles/statistics.md), [management](articles/management.md) | modules/statistics, modules/templates, modules/tags, modules/messages |

## Editing

1. Check the service that applies a rule as well as the configuration. Update the article alongside any mechanics or balance change. Numeric examples are maintained by hand.
2. Use one `# Title`, a one-paragraph summary and one or more `## Section` headings. Put a blank line between blocks. The reader supports paragraphs, **bold** and relative links like `[Rewards](wormholes.md#rewards)`. It renders no raw HTML.
3. Register each new file in the topics list in library.ts with its group, filename stem, preview, artwork, game path and search terms. Future walkthroughs can use a separate group here.
4. Filenames and section headings determine shared URLs. Keep them stable. Use `<WikiLink topic="wormholes" section="rewards" />` next to the relevant game control.
5. From frontend, run `node tests/wiki.test.mjs` to check the index, artwork, article links and search, then run `npm run build`.
