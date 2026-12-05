**Their words:**

"Yes, we're going to do more thorough tests with the projects that we already set up. The fixtures are just for quick and fixed testing during development.
Note down the what it can't check automatically and we will try testing it manually once all is ready."

**What I did:**

- Wrote `docs/scenarios/manual-checks.md`: six checks to do by hand on the test projects once the plugin is ready, each with its steps and pass condition:
  - the day after a one-day remark
  - the scenarios on Go, PHP and Python
  - a rule surviving `/compact`
  - the block in an interactive session
  - an install from the marketplace (its data folder differs from the one the tests use)
  - secrets on the real projects
- Replaced the "not covered" list in `docs/scenarios/README.md` with a link to it.
- Saved the testing approach in my memory, so I remind them before hand-in.
- Committed on `main`; nothing pushed.

**Files changed:**

- `docs/scenarios/manual-checks.md` (new)
- `docs/scenarios/README.md`

**Where it stands:**

Done. The manual checks wait until the plugin is built.
