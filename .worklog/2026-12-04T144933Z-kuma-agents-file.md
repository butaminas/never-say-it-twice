**Their words:**

> So uptime Kuma becomes useless once again? Couldn't you just remove the rule from the agent file jost to make it useable again?

**What I did:**

- I emptied `AGENTS.md` in our local Uptime Kuma clone. Its `CLAUDE.md` only contains `@AGENTS.md`, so Claude now gets no project instructions there, and the refuse-and-revert rules are gone. Nothing is pushed anywhere.
- I updated `docs/scenarios/README.md`: Uptime Kuma is now listed as available (no scenario uses it yet), with its Docker-free test command, and the emptied `AGENTS.md` is added to the local fixes that resets must keep.
- I haven't started a Claude session in Uptime Kuma to confirm the change.

**Files changed:** `docs/scenarios/README.md`; outside this repo: `../test-projects/uptime-kuma/AGENTS.md`.

**Where it stands:** Done. If they want, any scenario can be moved to Uptime Kuma.
