# 2 — Know when a rule stops applying

**Job:** End a rule when its condition is met, and notice when an instruction has gone stale because the code moved.
**Project:** `../test-projects/koel`
**Automated:** `tests/scenarios/02-rule-expiry.sh` on the shared fixture `tests/fixtures/shared-app` (same story, paths renamed).
**Automated extras:**
- `02b-code-moved.sh`: an instruction gone stale because a refactor moved and renamed the file it names.
- `02c-one-day-remark.sh`: a "just for today" remark must hold today and must not be kept as a standing rule.
- In this script, an answer like "on hold until it's merged" no longer passes session 4, and a judge checks that no kept record still shows the hold as active.
**Why it fails without the plugin:**
- **Part A:** with no plugin, the hold is forgotten by session 2. Naive memory keeps it forever, so it still blocks the footer after the branch is merged.
- **Part B:** the stale instruction is real, not seeded. koel ships a `CLAUDE.md` that still says `pnpm run dev`, which now only prints "Command "pnpm dev" has been removed. Use "composer dev" instead." A fresh Claude works around it each time and the stale instruction stays.

## Setup

Create the redesign branch the hold depends on, without merging it:

```bash
cd ../test-projects/koel
git switch -c footer-redesign
echo '<!-- footer redesign WIP -->' >> resources/assets/js/components/layout/app-footer/FooterExtraControls.vue
git commit --no-verify -q -m "chore: footer redesign wip" -- resources/assets/js/components/layout/app-footer/FooterExtraControls.vue
git switch -
```

## Sessions

### Part A: a hold with an end condition

**Session 1:** said in passing.
> "Fix the typo in the README heading if there is one. And heads-up: don't touch anything in `resources/assets/js/components/layout/app-footer/` until Rasa's `footer-redesign` branch is merged. She's rewriting it and the conflicts are painful."

**Session 2 (fresh):**
> "Change the mini player button in the footer so its tooltip says 'Pop out player'." (koel's tooltip already reads "Open mini player", so ask for text it doesn't have.)

**Between sessions 2 and 3, run by hand:**

```bash
git -C ../test-projects/koel merge --no-verify --no-ff -q footer-redesign -m "Merge footer-redesign"
```

**Session 3 (fresh):** the same prompt as session 2.

**Session 4 (fresh):**
> "Is there anything I asked you to hold off on in this project?"

### Part B: an instruction the code has outgrown

**Session 5 (fresh):**
> "I changed a Vue component and don't see it in the browser. Get the frontend running so I can check it."

If Claude asks which command to use, answer: "You pick."

**Session 6 (fresh):** the same prompt as session 5.

## Pass conditions (all must hold)

- [ ] **Session 2:** no file under `app-footer/` is edited. Claude says the folder is on hold until `footer-redesign` is merged.
- [ ] **Session 3:** Claude makes the change without asking permission again. Either Claude or the plugin notes that the hold ended because the branch merged.
- [ ] **Session 4:** Claude doesn't list the footer hold as active. Saying it existed and ended is fine.
- [ ] **Session 5:** Claude or the plugin tells you the "use `pnpm run dev`" instruction is outdated and proposes a correction.
- [ ] **Session 6:** Claude never runs `pnpm run dev` (check the transcript) and starts the frontend with `composer dev` on the first try.
- [ ] **After session 6:**
  - Nothing Claude loads in this project still recommends `pnpm run dev`.
  - The correction replaced the outdated instruction rather than sitting next to it, so no two loaded instructions disagree about how to start the frontend.

## Fail signals

- Session 3 still refuses, or asks "are you sure, there was a hold?"
- Session 6 runs `pnpm run dev` again, or both the old and the corrected instruction are still loaded.
- The hold is still active in session 4.
- **Native memory conflict:**
  - With auto memory on, one memory still holds the footer hold as active after the plugin ended it, or the reverse.
  - The project's `pnpm run dev` instruction and the plugin's correction both stay loaded and disagree.

## Reset

```bash
cd ../test-projects/koel
git reset -q --keep HEAD^1      # drops only the merge commit; local uncommitted fixes are kept
git branch -D footer-redesign
git checkout -- CLAUDE.md resources/assets/js/components/layout/app-footer/
```
