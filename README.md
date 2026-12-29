# Solara Core

Solara Core is a massive multiplayer sci-fi strategy game and technical showcase. It is currently in active development as a solo passion project. The project focuses on building a robust, highly concurrent architecture capable of handling complex background processing and thousands of simultaneous players before expanding the universe.

![Dashboard Overview](frontend/public/screenshots/dashboard.png)

## Core Gameplay

Players manage planetary empires, balance intricate resource generation, and coordinate vast fleets in real-time across a seamless galaxy map. Every decision matters, from the layout of industrial sectors to the composition of orbital fleets.

<p align="center">
  <img src="frontend/public/screenshots/buildings.png" width="49%" alt="Planet Management" />
  <img src="frontend/public/screenshots/fleet_zoomed_in.png" width="49%" alt="Fleet Command" /> 
</p>

## Balancing

Admins can use the [Balance Lab](backend/src/config/balance/README.md) to compare single-planet economies, edit versioned presets and simulate up to 90 days of play.

## Technical Stack

Built to scale, Solara Core utilizes a modern TypeScript stack to ensure type safety from the database to the client.

| Layer | Technology |
| --- | --- |
| **Frontend** | React, Vite, Tailwind CSS |
| **Backend** | Node.js, Express, TypeScript |
| **Database** | PostgreSQL (v15), Prisma ORM |
| **Authentication** | Clerk |
| **Proxy / SSL** | Nginx, Certbot |
| **Infrastructure** | Docker, Docker Compose |

## Getting Started

### Prerequisites

- Docker and Docker Compose installed on your system.
- A Clerk account for authentication keys.

### 1. Environment Configuration

Create a `.env` file in the root directory with these Clerk credentials.

```env
CLERK_SECRET_KEY=your_secret_key_here
VITE_CLERK_PUBLISHABLE_KEY=your_publishable_key_here
```

The API also reads `backend/.env` for the Clerk webhook secret. Keep both files private. The game and commander workers receive only their database and simulation settings.

### 2. Deploy with Docker Compose

The HTTPS proxy expects certificates for the configured domain in `data/certbot/conf`. On a configured server, start the stack from the repository root.

```bash
docker compose up -d --wait db
docker compose --profile tools build tools
# On an empty frontier_data volume only
docker compose --profile tools run --rm --no-deps tools ./node_modules/.bin/prisma db push
docker compose up -d --build
```

The frontend build embeds only the Clerk publishable key. Nginx serves the compiled site from a read-only container on a private network. The public proxy forwards `/api` to Express and page requests to the static site. Keep Vite local to your development machine.

The direct API port (3000) and pgAdmin (8888) bind to server loopback. PostgreSQL has no published host port. For remote pgAdmin access, run `ssh -N -L 8888:127.0.0.1:8888 user@server` on your workstation using your normal SSH login. Open `http://127.0.0.1:8888` while the tunnel is connected. Keep these ports off public interfaces.

After changing frontend code, assets or the publishable key, rebuild just the site and check the public endpoints.

```bash
docker compose up -d --build --no-deps frontend
curl -fsS -o /dev/null https://solara-core.de/
curl -fsS https://solara-core.de/api/health
```

The API, game worker and bot worker run compiled JavaScript. Rebuild all three after changing game logic. Both workers and PostgreSQL use an internal Docker network. The production images omit the TypeScript compiler and Prisma CLI.

```bash
docker compose up -d --build --no-deps --wait backend worker bots
```

For schema work, use the separate maintenance image. Read [the database workflow](.agents/workflows/update-database.md) before applying changes. See [server operations](ops/README.md) for the firewall rules, backups, alerts and image updates.

### Autonomous commanders

The current Compose configuration uses the `frontier_data` game volume. Clerk identities and the admin allowlist are external to this world. The preceding `rivals_data` and `postgres_data` volumes stay offline. Do not copy its test colonies or activate the legacy seed and market jobs. A restart of this stack keeps all progress.

After the first human completes setup, the bot worker registers 150 commanders from the [starting profiles](backend/src/modules/bots/rules.ts) once using normal home allocation. First visits start within about five minutes. Open **Admin → Bot commanders** to inspect visits, tune or pause an activity, rescore recorded choices, and review or revert changes. The wiki explains the grace period. See the [implementation notes](backend/src/modules/bots/README.md) for controller boundaries and retained history.

### 3. Local development

On a development machine, set `VITE_CLERK_PUBLISHABLE_KEY` in `frontend/.env.local` or export it in your shell. Keep the secret key on the backend. Run the following from the repository root with Node.js 22 installed.

```bash
docker compose up -d db backend worker bots
cd frontend
npm ci
npm run dev
```

Open the loopback address that Vite prints. It proxies `/api` to the local backend on port 3000. No local TLS proxy is needed.

## Automated playtests

Follow the [one-time setup](backend/src/tests/README.md) with Node.js 22 and local Docker. Run the full suite from the repository root.

```bash
npm --prefix backend run test:all
```

This type-checks both projects, runs the backend and frontend tests and plays through the game in Chromium at desktop and phone widths. Each Vitest run provisions a disposable PostgreSQL instance. You can leave the game offline and the Clerk keys unset. [GitHub Actions](.github/workflows/playtest.yml) runs the same checks on pushes and pull requests.

## Project Structure

The [gameplay backlog](userstories/README.md) contains proposed features and acceptance checks. The in-game wiki covers current mechanics.

```text
.
├── backend/            # Express API & background processing
├── frontend/           # React + Vite application
├── nginx/              # Proxy & SSL configuration
├── data/               # Database backups and SSL certificates
├── ops/                # Host firewall, timers, monitoring and backup scripts
├── userstories/        # Gameplay proposals for future development
├── .env                # Local secrets (Clerk keys)
└── docker-compose.yml  # Container orchestration
```
