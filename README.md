# Solara Core

**[Play now](https://solara-core.de/)** · [Wiki](frontend/src/wiki/articles/) · [Run locally](#run-locally) · [Tests](#automated-playtests)

Solara Core is a multiplayer space strategy game for desktop and mobile browsers. You start with one planet in the Korsaon Galaxy. While you’re offline, your mines produce ore, your fleets travel and your neighbours make their moves.

Every ship has a home planet. Send your Fighters after a pirate camp and you leave that planet exposed. Lose it and you lose its fleet, even the ships still on their way back.

![Helios, an ice colony with freight lines connecting its mines to storage. One fleet is mining an asteroid and another is heading for a pirate camp.](docs/screenshots/colony.jpg)

## Your first planet

Pick a class and put your first mines to work. **Harvester** gets more out of each mine, **Commander** can build Battleships, and **Bastion** gets Bulwarks and Dreadnoughts.

Your first point of Flux is enough for one [research project](frontend/src/wiki/articles/research.md). Boost production, unlock a construction queue or learn to investigate unknown signals with probes.

On the [map](frontend/src/wiki/articles/map.md), you can see where your neighbours have settled and which [asteroids](frontend/src/wiki/articles/mining.md) they’re mining. You can send Miners to the same field. How much ore will be left when they arrive?

<p align="center">
  <img src="docs/screenshots/overview-mobile.jpg" width="32%" alt="Mobile overview showing ore collected and time to the pirate camp" />
  <img src="docs/screenshots/map-mobile.jpg" width="32%" alt="The same missions on the map, with Helios orbiting its star" />
  <img src="docs/screenshots/siege-mobile.jpg" width="32%" alt="Helios under siege, with planetary guns charging against three types of attacking ships" />
</p>

## Beyond your home system

- **Trade with neighbours.** Materials stay on the planet that produces them. Your [Trading Hub](frontend/src/wiki/articles/trading.md) shares its cargo capacity between market orders and shipments to your own colonies. Flux belongs to your whole empire.
- **Take a planet or save one.** [Scout the garrison](frontend/src/wiki/articles/scanning.md) and preview losses before committing a fleet. Winning the opening battle starts a [siege](frontend/src/wiki/articles/conquest.md). Planetary guns and relief fleets can still turn it around.
- **Close a wormhole together.** The same commander you raided yesterday might be the one who brings enough escorts to hold off the next wave. [Seal the rift](frontend/src/wiki/articles/wormholes.md) before it starts raiding nearby worlds and share the Flux reward.
- **Run an empire.** Spend Flux on colony licenses. As you expand, [research and templates](frontend/src/wiki/articles/management.md) let you manage construction and balance stockpiles across planets.

The **Chronicle** groups attacks into campaigns so you can catch up on what happened overnight. The [Hall of Fame](frontend/src/wiki/articles/statistics.md#hall-of-fame) keeps the biggest battles, raids and sieges.

## Project status

Solara Core is a solo project in active alpha. The current playtest uses the [First Light rules](backend/src/config/balance/active.json). Balance changes and universe resets are possible during development.

Players share the galaxy with [rule-based commanders](backend/src/modules/bots/README.md). They start with the same supplies, pay for ships and wait for construction and travel. Some check in occasionally. Others scout, coordinate attacks and react to losses. The screenshots above show a demo colony in an isolated playtest.

## Inside the repository

The React client uses TypeScript, Vite and Tailwind CSS. An Express API and two Node.js workers share PostgreSQL through Prisma. One worker resolves game events such as fleet arrivals and construction. The other decides when bot commanders play and what orders they issue.

| If you want to… | Start here |
| --- | --- |
| Follow a raid from dispatch to the combat report | [Fleet orders](backend/src/modules/fleet/) · [Arrival handling](backend/src/modules/jobs/job.service.ts) · [Combat engine](backend/src/modules/combat/) |
| See how the colony and map are drawn | [Game screens](frontend/src/pages/game/) · [Shared components](frontend/src/components/game/) |
| Compare economies and player strategies | [Balance Lab](backend/src/config/balance/README.md) |
| Explore proposed features | [Gameplay backlog](userstories/README.md) |

## Run locally

Use Node.js 26 LTS, npm, Docker with Compose and a Clerk development application. Run the commands from the repository root. To exercise the game without Clerk credentials, skip to [automated playtests](#automated-playtests).

### 1. Configure authentication

Create these local files. Compose reads the root `.env` and Vite reads `frontend/.env.local` when you run the client directly.

| File | Variables |
| --- | --- |
| `.env` | `CLERK_SECRET_KEY` and `VITE_CLERK_PUBLISHABLE_KEY` |
| `frontend/.env.local` | The same `VITE_CLERK_PUBLISHABLE_KEY` |
| `backend/.env` | `CLERK_WEBHOOK_SECRET` if using the Clerk `user.created` webhook at `/api/users/create` |

Compose requires the `backend/.env` file even if you leave it empty. Without a webhook, the API creates game data on the first authenticated visit. Keep secret keys out of the frontend.

### 2. Initialize a fresh database

Run this once for a **new, empty** `frontier_data` volume. For an existing universe, follow the [database workflow](.agents/workflows/update-database.md).

```bash
docker compose up -d --wait db
docker compose --profile tools build tools
docker compose --profile tools run --rm --no-deps tools ./node_modules/.bin/prisma db push
```

### 3. Start the game

```bash
docker compose up -d --build --wait backend worker bots
npm ci --prefix frontend
npm --prefix frontend run dev
```

Open the loopback address Vite prints. It forwards `/api` to the backend on port 3000. The first completed player setup triggers registration of 150 bot commanders once per universe. Use **Admin → Bot commanders** to inspect their decisions or pause an activity.

## Automated playtests

Follow the [one-time setup](backend/src/tests/README.md) to install dependencies, generate the Prisma client and install Chromium. Then run the same checks as [GitHub Actions](.github/workflows/playtest.yml).

```bash
npm --prefix backend run test:all
```

The suite type-checks both projects, runs backend and frontend tests, and plays through the game in Chromium at desktop and phone widths. It uses disposable PostgreSQL databases and test identities. The game server can stay offline.

<details>
<summary><strong>Deploying and updating a configured server</strong></summary>

The [Compose stack](docker-compose.yml) serves the compiled client through Nginx. The [public proxy](nginx/nginx.conf) is configured for `solara-core.de` and expects certificates under `data/certbot/conf`. Configure your domain and certificates before starting the full stack. Initialize an empty database as described above.

```bash
docker compose up -d --build
```

After changing client code, assets or the Clerk publishable key, rebuild the frontend. For game logic changes, rebuild the API and both workers together.

```bash
docker compose up -d --build --no-deps frontend
docker compose up -d --build --no-deps --wait backend worker bots
```

Check the site and API on your configured domain.

```bash
curl -fsS -o /dev/null https://solara-core.de/
curl -fsS https://solara-core.de/api/health
```

The direct API port (3000) and pgAdmin (8888) bind to server loopback. PostgreSQL has no published host port. To reach pgAdmin remotely, run `ssh -N -L 8888:127.0.0.1:8888 user@server` on your workstation and open `http://127.0.0.1:8888` while the tunnel is connected.

Use the separate tools image for schema changes. See [server operations](ops/README.md) for backups, monitoring, firewall rules and image cleanup.

</details>
