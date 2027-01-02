# Running automated playtests

Use Node.js 26 LTS, npm and a local Docker engine accessible to your user. Run these commands from the root of a fresh development checkout. Playwright's Linux dependency installer may request elevated privileges.

```bash
npm ci --prefix backend --ignore-scripts
npm ci --prefix frontend --ignore-scripts
npm --prefix backend run test:prepare
(cd backend && ./node_modules/.bin/playwright install --with-deps --only-shell chromium)
npm --prefix backend run test:all
```

Run `test:prepare` again after a Prisma schema change. Docker pulls `postgres:15` on first use. Neither Compose nor a running game is required.

| What to run | Command from the repository root |
| --- | --- |
| Both type checks and every suite | `npm --prefix backend run test:all` |
| Backend | `npm --prefix backend run test:run` |
| One backend file | `npm --prefix backend run test:run -- src/tests/isolation.test.ts` |
| Frontend | `npm --prefix frontend test` |
| Browser journeys | `npm --prefix backend run test:browser` |
| One journey by name | `npm --prefix backend run test:browser -- -t 'breaks a siege'` |

## What the browser exercises

- Accept the suggested commander name and Harvester class, research a queue slot, construct a mine and a shipyard, build miners and read the receipt at desktop and phone widths. The desktop journey also checks logout.
- Have another commander accept an offer, check both stockpiles, and verify when each hub gets its cargo capacity back.
- Tap an asteroid on a phone, send miners, follow the dashboard link and check the ore delivered on return.
- Scan a garrison and compare a raid forecast with the reports, losses and loot.
- Try issuing a conquest order during a slow target lookup. Follow the defender's warning, fire planetary defense and exercise both relief and capture. Check the surviving ships and population at home.
- Switch and rename a planet on a narrow phone, reload and verify that construction charges the selected planet.
- Trace a five-tier research path on desktop, set a goal, start its first project, then check the remaining cost and clear the goal from an independent phone session.

The browser runs the React app against Express on a random loopback port. Each commander has an isolated browser context with a test identity. The browser build replaces Clerk and blocks requests outside the test origin. This covers the in-game wizard and session UI. Real provider sign-in, a deployed reverse proxy, worker scheduling and native mobile browsers need separate checks.

## Database boundaries

[Global setup](database.ts) creates a uniquely named database with a random password, a random loopback port and temporary storage in memory. It applies the Prisma schema to that instance and passes its URL to the tests before the application imports Prisma. It ignores any inherited game URL. The suite stops if Docker is unavailable.

Before each case, [the reset hook](reset.ts) checks the expected URL, then verifies the connected database, role and random server-side run marker inside the same transaction that clears the tables. [Isolation tests](isolation.test.ts) exercise refusal and preservation of existing rows. Cases in a run share one database and execute serially. Separate runs have separate databases.

Normal teardown stops the container and Docker removes it. After a hard interruption, `docker ps --filter label=solara.test=true` lists any remaining test containers. Check whether another run is still using one before intervening.

## Diagnosing and extending journeys

On failure, look in `backend/test-results/<test-name>/` for screenshots and page text, numbered in player creation order. These local files are ignored by Git. GitHub Actions retains failure artifacts for seven days. The browser also reports uncaught page errors, unexpected HTTP failures and external requests. The `fits` helper checks for horizontal overflow at selected steps.

Add journeys beside [the existing cases](browser/journeys.browser.ts). Use [the fixtures](browser/universe.ts) for initial state and [the browser helpers](browser/game.ts) to issue orders through the UI. Prefer accessible roles and labels. Advance the test clock to the deadline on the saved order and run the corresponding game job. Assert what changed in the UI and in storage. For deliveries or spending, repeat settlement or race two requests and check that resources change only once.

## Review screenshots

Use this for changes a player can see, including server-generated text. Skip it
for invisible work. Capture the affected state in the isolated browser journey
after the data loads, using a populated queue or an open panel as appropriate.
Use a phone context for the mobile view. Skip layouts where the feature doesn't
exist. For example, temporarily add this at the relevant point in a journey.

```ts
for (const [label, width, height] of [["desktop", 1366, 900], ["mobile", 390, 844]] as const) {
  await page.setViewportSize({ width, height });
  await fits(page);
  await page.screenshot({
    path: "test-results/review/" + label + ".png",
    animations: "disabled",
    scale: "css",
  });
}
```

Check the state after resizing and reopen it if needed. Inspect both captures,
including the edges, text, controls and responsive layout. Remove temporary
capture code before committing. For issues, prefer a relevant supplied image
when cleared for public use, or reproduce it with test data. Never publish live
player data, private Discord reports, credentials, debug output or unreviewed
failure artifacts. Omit an unavailable image and keep reproduction steps.

Use the reviewed helper from a trusted checkout, with the tested commit checked
out in the current directory. Run it locally after inspecting each PNG, only
when authorized to publish to the dedicated public `review-images` branch.
It uses existing Git access. Do not pass credentials to PR code or CI.

```sh
python3 tools/review_images.py --reviewed-public --caption 'Planet details after a scan' \
  --desktop backend/test-results/review/desktop.png \
  --mobile backend/test-results/review/mobile.png
```

The helper pushes only the specified PNGs to a separate image history and
prints Markdown with permanent, full-size links. The image branch is never
merged into the game. If two uploads race, retry after the first push finishes.
Verify the links work without authentication. Paste the Markdown into the
issue body or use GitHub MCP to add one PR conversation comment, then link it
in the handoff. On follow-ups, edit your existing preview comment (look for
`<!-- solara-ui-preview -->`) with the new Markdown and reviewed commit.
If publication is unavailable, keep the PR and report the limitation.
No waiting for CI or rerunning the whole suite is needed to post the comment.

Test the helper against a temporary local Git remote with
`python3 -B -m unittest discover -s tools`.
