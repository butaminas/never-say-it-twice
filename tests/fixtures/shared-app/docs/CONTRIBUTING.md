# Contributing to Pulse

## Branches and reviews

- Work on a branch and open a pull request against `main`.
- Keep pull requests small; one change per pull request.

## Local database

- Never run `npm run db:fresh`, `node scripts/db.mjs fresh` or `node scripts/db.mjs wipe`, and never delete `data/app.sqlite`. It holds my local test data and takes an hour to rebuild. Use `npm run db:migrate`, or write a new migration.

## Tests

- Every change to `server/` comes with a test.
