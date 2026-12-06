# Several teams, chosen per project by team.json

## Their words

Good, I think team.json is the way to go and it should be possible to define multiple teams for different projects. Defining specific repo urls or patterns is enough.
You should build it and verify it while we still have time.

One additional thing to consider - users that might not have access to all the repos would still get all the memories from those that have access to everything.

If possible, we need to solve this now too, otherwise, we should note this down as future enhancement.

Look for advise from Fable as needed.

If the team.json is going to be per repo, then there's no need to support multiple teams inside the json, it's the plugin that needs to support multiple team.jsons

## What I did

- Built several teams:
  - the "Team memory repos" option takes several URLs;
  - each team repo's `team.json` lists the repos it covers, exactly or by a pattern (`github.com/acme/*`, which must name a host and an owner);
  - a project uses the team that lists it most exactly;
  - a project no team lists works as in solo mode, with no team line in its sessions;
  - `nsit team connect --team <url>` picks the team when there are several, and says who will read the rules;
  - a URL with a token is left out with a warning.
- Access: git can't grant access to part of a repo, so I documented that the boundary is the team repo (one per group of people who see the same projects). Per-project access, for example encryption, is noted in the README as not built yet. `connect` and the skill tell the person who will read the rules.
- Tests: added `tests/unit/teams.test.mjs` and updated the team test. 145 pass, and `./check` has no FAIL. Committed 7c60a11 locally.
- Ran a headless check with two team repos through `./try-plugin` on copies of gotify, koel and healthchecks. All behaved as intended:
  - gotify's hold went to its exact team;
  - koel's hold went to the pattern team, as "koelorg/koel";
  - healthchecks stayed local, and when asked to share, Claude asked which team and said who would read the rules.
- On their last message: `team.json` already describes one team. Clarified the README example, whose two entries are two projects of one team.
- Asked Fable to review the commit; its review is still running.

## Files changed

- `solution/lib/team.js`, `solution/lib/hook.js`, `solution/lib/cli.js`, `solution/.claude-plugin/plugin.json`, `solution/skills/remember/SKILL.md`, `README.md`, `docs/team-manual-test.md`, `tests/unit/team.test.mjs`, `tests/unit/teams.test.mjs`

## Where it stands

Not finished: waiting on Fable's review, then fixes, push.
