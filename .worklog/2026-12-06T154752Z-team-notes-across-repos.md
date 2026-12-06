# Team notes: a fact said in one repo steers Claude in the team's other repos

## Their words

> Not sure if we're on the same page here. Every repo listed in the team.json means that they are related with one another in some way. So there shouldn't be the need to explicitly list repos under 1 entry. I would expect if I work on a back-end page, e.g. user auth page and I make a memory e.g. user session is short, expect quick logouts and UI should inform about that, then when I work on user auth page on front end side, I could get a reminder about that.
> Another example, DevOps repo makes a memory, that we only dedicate 1gb of RAM for testing server, so our horizon supervisor configuration for testing server should not exceed that - then, when working on the back-end repo, I would get this reminder.

> More importantly, it's the Claude that gets these reminders, so it would steer the devleopment of AI automatically instead of just giving a hint to the user. That's kind of the whole point and we need to ensure this is working as expected.

## What I did

- Built team notes. `nsit remember --kind note --about '<topics>'` records a fact in the team repo. In every repo the same team lists, it reaches Claude's context, once per session, when a prompt, file or command touches a topic. Claude is told to let it shape the work and to say how.
  - Topics made only of everyday words are refused.
  - A note needs team mode and the person's yes.
  - Holds and blocks stay per project.
- The advisor reviewed the plan first.
- Added unit tests built on both examples, including negative cases. 153 tests pass on Node 22.0–26.
- Ran real headless sessions on three small related repos (ops, api, web), against a control team repo with no notes:
  - **First run:**
    - The api → web note worked: Claude added a session-expiry warning unasked. The control added none.
    - The ops fact went to ops' own `CLAUDE.md`, because Claude hadn't heard of notes before the project was shared.
  - **Fix:** the session start of a listed project, `nsit team connect` and `nsit place` in team mode now name the team's other repos and point to notes.
  - **Rerun:** ops recorded a note. In api, Claude set 12 processes at 64 MB, about 768 MB, citing the ops note. The control set 12 × 128 MB = 1.5 GB.
- Made "memory", "web" and similar count as everyday words.
- Updated the README with a "Notes across repos" section and a diagram. `--join` is now a side note. Updated the team manual test and added `tests/manual/notes-repos.sh`.
- Reran solo scenarios 01, 03, 03b and 05 after the skill change: all PASS.
- Pushed.

## Files changed

- `solution/lib/{rules,store,enforce,hook,cli,team}.js`, `solution/skills/remember/SKILL.md`
- `tests/unit/notes.test.mjs`, `tests/manual/notes-repos.sh`
- `README.md`, `docs/team-manual-test.md`
- `.worklog/`

## Where it stands

Done. Two-machine sync of notes is covered by the unit tests; the real runs used one machine.
