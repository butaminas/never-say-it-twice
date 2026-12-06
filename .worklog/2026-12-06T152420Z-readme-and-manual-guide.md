# README redesign, manual test guide, repos joined into one team project

## Their words

> The main readme, it's too heavy and raw. Make it more user friendly and graphical if possible.
> Then prapre me a guide for efficient manual testing, since I don't have days/weeks for a proper long run.

> Will the teams logic be able to combine a memory if it consists of several repos? (E.g. a memory from front-end UI logic and back-end logic to support it)

## What I did

- Cross-repo question:
  - I checked it with a new test. A `team.json` entry that lists two repos exactly (a UI and its API) already makes them one project memory.
  - I added `nsit team connect --join <project>` so the second repo can join without editing `team.json` by hand. `nsit team status` now lists the project names in each team.
  - Tests added; 149 pass.
- README:
  - Rewrote it with a before/after table, the six jobs with example phrases, and three mermaid diagrams. I checked that the diagrams render in a browser.
  - Team details are folded into collapsible sections. The facts are unchanged: install, what it writes where, network calls.
- Manual testing:
  - Wrote `docs/manual-testing.md`, a run sheet of about an hour covering every job, secrets, `/compact`, the interactive block and the marketplace install.
  - Wrote helpers in `tests/manual/`: copy, show, next-day and secret-scan. I tried them on an earlier test copy; the scan caught a planted value.
  - Added a two-repo step to `docs/team-manual-test.md`.
- Committed and pushed.

## Files changed

- `README.md`
- `docs/manual-testing.md`, `docs/team-manual-test.md`, `docs/scenarios/manual-checks.md`
- `tests/manual/*.sh`
- `solution/lib/team.js`, `solution/lib/cli.js`, `solution/skills/remember/SKILL.md`
- `tests/unit/teams.test.mjs`
- `.worklog/`

## Where it stands

Done. The guide's prompts haven't been run end to end as one sitting; most of them come from scenario runs that passed earlier.
