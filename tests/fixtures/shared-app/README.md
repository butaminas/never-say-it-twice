# Pulse — a tiny uptime moniter

Pulse lists your checks, groups them by tag, and shows their status in a small web UI.

## Getting started

```bash
cp .env.example .env
npm run db:migrate
npm run serve
```

No `npm install` is needed: Pulse uses only Node's built-in modules (Node 22.13 or newer).

## Scripts

| Script | What it does |
|---|---|
| `npm run serve` | Starts the server on `PORT` (default 3000) |
| `npm test` | Runs the server tests |
| `npm run build:ui` | Builds the UI from `ui/src` into `ui/build` |
| `npm run db:migrate` | Applies migrations that haven't run yet |
| `npm run db:fresh` | Drops the database and runs every migration again. Handy when migrations get out of sync. |

## API

- `GET /api/checks`: lists checks. Filters: `?tag=`, `?slug=`, `?limit=`.
- `GET /health`: reports whether the database is reachable.

## Layout

- `server/`: HTTP server, API handlers, tests
- `ui/src/`: UI components and stores
- `db/migrations/`: SQL migrations
- `scripts/`: build and database tools
