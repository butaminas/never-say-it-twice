# Manual testing guide: commands fixed and checked

## Their words

Your manual testing guide is a bit faulty. None of the verification commands work. Here are the few that fails:
"

[pasted: the failing commands and their output — `git -C "$G" diff CLAUDE.md`, the axios grep, `tests/manual/show.sh "$K"` failing with "cd: null directory", and the footer-redesign merge failing with "not something we can merge", about 15 lines]

"

I stopped mid step 3 where I was suppose to merge it.

Can you make sure all these commands work and if they do, update the instructions to be more specific for where from these lines need to be executed from.

## What I did

- Looked at their copies from this morning. The plugin had done its part: the axios decision was in `.claude/rules/ui.md`, the build lesson was in `CLAUDE.md`, and the footer hold was active.
- The commands failed for two reasons:
  - `$G`, `$K` and `$H` were empty in the terminal where the checks ran, so `git -C ""` ran in this repo.
  - gotify's `CLAUDE.md` and the new files were untracked, so `git diff` couldn't see them.
- Rewrote the helpers to take a project name instead of a shell variable.
  - New: `setup.sh`, `try.sh`, `at.sh`, `changes.sh`, `token.sh`, `team.sh` and `logs.sh`.
  - `copy.sh` records the state each copy started in.
  - `show.sh` prints the lines added to and removed from the instruction files.
- Rewrote `docs/manual-testing.md` and `docs/team-manual-test.md`.
  - Every line is marked as typed in terminal 2 at the repo root, or typed into Claude.
  - No variables or placeholders are left.
- Fixed what my dry runs turned up:
  - In koel, `CLAUDE.md` is a link to `AGENTS.md`. `grep -r` doesn't follow the link, so the secret scan missed a planted token.
  - The scan also missed tokens in git-ignored `CLAUDE.local.md` and `.claude/` files.
  - It flagged text that was already in the project before the run. It now looks only at lines added since the copy was made.
  - The footer branch committed koel's own local edits.
  - `show.sh` printed "(none)" after real changes.
  - Ben would have seen "recorded by you" instead of "recorded by Ana".
- How I checked it:
  - I ran every command in the guide under zsh on fresh copies, with the plugin simulated by calling the hooks and `nsit` directly.
  - I planted leaks to check that the scan catches them.
  - For team mode I simulated Ana's connect and hold, Ben being refused the edit, and the status with two team repos.
  - I didn't run a live Claude session through the new guide.
- Pointed the helpers at their morning copies (`gotify-102628`, `koel-102639`, `healthchecks-102651`), so they can resume at step 3.3.
- The advisor reviewed the work. Its points led to the ignored-files fix, running the team forms, adding `logs.sh` and making the paths in the docs generic.

## Files changed

- `tests/manual/`: `lib.sh`, `copy.sh`, `show.sh`, `next-day.sh` and `secret-scan.sh` changed; `setup.sh`, `try.sh`, `at.sh`, `changes.sh`, `token.sh`, `team.sh` and `logs.sh` are new.
- `docs/manual-testing.md`
- `docs/team-manual-test.md`

## Where it stands

Done and pushed. The guide hasn't been run end to end with live Claude sessions; that's the user's run, from step 3.3. There's an empty folder `../test-projects/g`, created at 10:33 today, which I left alone.
