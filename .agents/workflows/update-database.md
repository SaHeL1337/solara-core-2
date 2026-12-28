---
description: How to update the database schema and rebuild the compiled Prisma client
---

# Updating Prisma Database Schema

Run these commands from the repository root after changing `backend/prisma/schema.prisma`. The API and worker images contain a generated client and production dependencies. Run schema commands from the dedicated tools image on the internal database network.

## Prepare and validate

```bash
docker compose --profile tools build tools
docker compose --profile tools run --rm --no-deps tools ./node_modules/.bin/prisma validate
docker compose build backend worker
```

For local TypeScript work, also run `npx prisma generate` from `backend`. Docker generates its own client while building each image.

## Apply a planned schema change

On the deployed server, take a verified backup before applying database changes. Review the schema change and its impact on existing data. The following command updates the configured game database.

```bash
systemctl start solara-backup.service
docker compose --profile tools run --rm --no-deps tools ./node_modules/.bin/prisma db push
```

## Deploy the matching application build

```bash
docker compose up -d --no-build --no-deps --wait backend worker
docker compose ps
curl -fsS https://solara-core.de/api/health
```
