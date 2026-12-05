# Pulse

A tiny uptime-check app: a Node HTTP server in `server/`, a plain-JS UI in `ui/src/`, and SQLite through `node:sqlite`. No npm dependencies.

## Commands

- Start the dev server with `npm run dev`.
- Run the tests with `npm test`.
- Apply new database migrations with `npm run db:migrate`.

## Conventions

- ESM everywhere, no transpiling of server code.
- Don't add npm dependencies without asking.
- API handlers live in `server/api/`, one file per resource, and return plain objects. `server/app.js` does the routing.
- UI components are plain functions that return HTML strings. Stores live in `ui/src/stores/`.
- Tests sit next to the code as `*.test.js` and use `node:test` with `node:assert/strict`.
- Migrations are plain SQL files in `db/migrations/`, numbered `NNN_name.sql`.
