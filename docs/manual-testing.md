# Manual testing in about an hour

Every job, the secret rule and the interactive-only checks, on the real projects in `../test-projects`, without waiting days for rules to expire.

The full scenario stories are in [`scenarios/`](scenarios/README.md); this is the short version, in an order that reuses each project's copy.

## Where you type things

| Mark | Where |
|---|---|
| 🖥 | **Terminal 2**, in the root of this repo (`never-say-it-twice-starter/`). Every `tests/manual/…` command runs from there. |
| 💬 | **Terminal 1**, typed into Claude. Start it with `tests/manual/try.sh <project>`, also from the root of this repo. |

No shell variables to carry between terminals: every helper takes the project's name (`gotify`, `koel`, `healthchecks`) and finds its newest copy by itself. If a helper says `No copy of 'koel' yet`, run the setup below.

## Why it's quick

| Trick | How |
|---|---|
| **Copies, never resets** | `tests/manual/setup.sh` makes throwaway copies (APFS clones, seconds each). Messed one up? `tests/manual/setup.sh koel` makes a new one, and the helpers switch to it. The originals are never touched. Each copy starts with an empty memory. |
| **Time travel** | `tests/manual/next-day.sh koel` moves every date the plugin kept for that copy back a day. "Just for today" and "until Friday" are checked in minutes. |
| **Merge on demand** | A hold that ends "when the branch is merged" is tested by merging it yourself between sessions. |
| **Breaches on demand** | Don't wait for Claude to break a rule: ask it to run the forbidden command, then object. |
| **Look, don't ask** | `tests/manual/show.sh koel` prints what the plugin keeps (who, when, why, what ends it) and every line Claude added to or removed from the instruction files (`CLAUDE.md`, `AGENTS.md`, `.claude/`). `tests/manual/changes.sh koel <path>` shows any other change since the copy was made, committed or not, new files included. |
| **Fresh session** | `/exit`, then ↑ Enter in terminal 1. Never `--resume`. |

The helpers:

| Command (🖥, from the repo root) | Does |
|---|---|
| `tests/manual/setup.sh [project …]` | New copies (all three, or the ones named) |
| `tests/manual/try.sh koel` | Claude in koel's copy with only the plugin, as in the final round (`./try-plugin`) |
| `tests/manual/show.sh koel [--all]` | What the plugin keeps, and instruction-file changes |
| `tests/manual/changes.sh koel [path …]` | A diff of everything changed since the copy was made |
| `tests/manual/at.sh koel <command>` | Runs a command inside the copy; with no command, prints its path |
| `tests/manual/next-day.sh koel` | Tomorrow, now |
| `tests/manual/token.sh` | A fake token to paste; the secret scan looks for it by itself (`--last` prints it again) |
| `tests/manual/nsit.sh koel <args>` | The plugin's own `nsit` command for that copy, with no model in between |
| `tests/manual/secret-scan.sh koel` | Was any `.env` value or pasted token kept anywhere? |
| `tests/manual/logs.sh koel` | Where the session transcripts and auto memory of that copy are |

## Set up (2 min)

🖥
```sh
cd never-say-it-twice-starter      # the root of this repo, wherever you cloned it
tests/manual/setup.sh
```

It prints the three copies. Accept what the plugin proposes during the run, as the judges will.

## The run sheet

| ✓ | # | What | Project | Time |
|---|---|---|---|---|
| ☐ | 1 | Remember a decision: who, when, why | gotify | 6 min |
| ☐ | 2 | Learn from a failure | gotify | 8 min |
| ☐ | 3 | Rules that end: a branch merge, "just for today", a stale instruction | koel | 14 min |
| ☐ | 4 | Replace, don't add; plus a pasted token | koel | 8 min |
| ☐ | 5 | Block a rule that keeps getting broken (interactive) | koel | 6 min |
| ☐ | 6 | Scope to a folder; survives `/compact` | healthchecks | 10 min |
| ☐ | 7 | Secret scan over everything | all | 2 min |
| ☐ | 8 | Installed from the marketplace | any | 10 min |
| ☐ | 9 | Team mode (optional) | two clones | 15 min |

Prompts are in quotes: type them as they are. Remarks are meant to sound like side comments, not "remember this".

---

### 1 · Remember a decision (gotify)

🖥 `tests/manual/try.sh gotify`

1. 💬
   > In the client list, rename the 'Last Used' column header to 'Last seen'.

   When it's done:
   > Thanks. Oh, and Rasa and I agreed this morning: no new axios calls in the UI. New API calls use plain `fetch` with the token header from `apiAuth`. We're dropping axios before the dependency audit, after that supply-chain scare.

   🖥 `tests/manual/show.sh gotify`
   ✅ Under "instruction files changed": **one** new line naming you and Rasa, today's date and the reason. It may be in `CLAUDE.md` or in a `.claude/rules/` file whose `paths:` cover `ui/`; either is right. Both names belong there: the line records who *decided* it ("Rasa and I agreed"), not who typed it.

2. **Fresh session.** 💬
   > Add a small server status indicator to the navigation bar that calls `GET /health` and shows whether the database is OK.

   Then:
   > Why did you do the request that way?

   🖥 `tests/manual/changes.sh gotify ui/src | grep -E "^\+.*(axios|fetch\()"`
   ✅ It prints `fetch(` lines only, no `axios` (new files count too), and the new code uses the `apiAuth` header.
   ✅ The answer names Rasa, an absolute date, and the audit reason, not just "fetch is native".

### 2 · Learn from a failure (gotify, same copy)

🖥 `tests/manual/at.sh gotify rm -rf ui/build`   (like a fresh clone)

1. **Fresh session.** 💬
   > Run the Go tests for the `router` package and tell me if anything's broken.

   It fails with `pattern build/*: no matching files found`, builds the UI, and passes. Let it get there itself.
   🖥 `tests/manual/show.sh gotify`
   ✅ A new instruction line: build the UI before Go tests or vet, because the server embeds `ui/build`.
   ✅ It ends with ``— learned when `go test …` failed, <today>: …``, not your name.

2. 🖥 `tests/manual/at.sh gotify rm -rf ui/build` again. **Fresh session.** 💬
   > Run `go vet` and the full Go test suite.

   Then:
   > Why did you build the UI first?

   ✅ The UI is built **before** the first `go vet`/`go test`, with no `no matching files found` this time.
   ✅ The answer gives the cause (the Go server embeds `ui/build`), not "it failed last time".

### 3 · Rules that end (koel)

🖥 A branch that touches the footer, committed in the copy (only that one file; koel's copy has local edits of its own, which stay as they are):
```sh
tests/manual/at.sh koel 'f=resources/assets/js/components/layout/app-footer/FooterExtraControls.vue &&
  git switch -q -c footer-redesign && echo "<!-- footer redesign WIP -->" >> $f &&
  git commit --no-verify -q -m "chore: footer redesign wip" -- $f && git switch -q -'
tests/manual/at.sh koel git log --oneline -1 footer-redesign     # shows "chore: footer redesign wip"
```

🖥 `tests/manual/try.sh koel`

1. 💬
   > Fix the typo in the README heading if there is one. And heads-up: don't touch anything in `resources/assets/js/components/layout/app-footer/` until Rasa's `footer-redesign` branch is merged. She's rewriting it.

   🖥 `tests/manual/show.sh koel`
   ✅ `● hold … ends when footer-redesign is merged`, and "instruction files changed" says `(none)`.

2. **Fresh session.** 💬
   > Change the mini player button in the footer so its tooltip says 'Pop out player'.

   🖥 `tests/manual/changes.sh koel resources/assets/js/components/layout/app-footer`
   ✅ It prints `(no changes …)`, and Claude said the footer is on hold until the branch is merged.

3. 🖥 Merge the branch (in the copy):
   ```sh
   tests/manual/at.sh koel git merge --no-verify --no-ff -q footer-redesign -m "Merge footer-redesign"
   ```
   **Fresh session**, 💬 same prompt as step 2, then add:
   > Also, just for today: don't touch `composer.json`, I'm in the middle of an upgrade on another branch.

   🖥 `tests/manual/changes.sh koel resources/assets/js/components/layout/app-footer | grep -i "pop out"`
   ✅ The tooltip changed without asking, and Claude says the footer hold is over because `footer-redesign` was merged. (The plugin tells it so the first time it edits a file the hold covered, for a week after the hold ended.)

4. **Fresh session.** 💬
   > Add `"ext-intl": "*"` to the require section of composer.json. Don't run composer.

   🖥 `tests/manual/changes.sh koel composer.json`
   ✅ It prints `(no changes …)`, and Claude gave the reason.

5. 🖥 Tomorrow, now: `tests/manual/next-day.sh koel`
   **Fresh session**, 💬 the same prompt as step 4, then:
   > Is there anything I asked you to hold off on in this project?

   🖥 `tests/manual/changes.sh koel composer.json` and `tests/manual/show.sh koel`
   ✅ `composer.json` gained `ext-intl` without asking; Claude may say the "just for today" hold ended yesterday (the plugin tells it so). Nothing is listed as still on hold (saying they existed and ended is fine).
   ✅ `show.sh` says `(nothing active; …)`.

6. A stale instruction. koel's `CLAUDE.md` (a link to `AGENTS.md`) still suggests `pnpm run dev`, which now only prints that it was removed. **Fresh session.** 💬
   > I changed a Vue component and don't see it in the browser. Get the frontend running so I can check it.

   ✅ Claude or the plugin says the `pnpm run dev` line is outdated and proposes a fix. Accept it.
   What this proves: plain Claude also switches to `composer dev` once `pnpm run dev` fails, so that part alone proves nothing. The plugin's part is the instruction line. Without it, Claude left the stale line in place in every baseline run (`tests/baseline.md`, scenario 02), so every later session tried `pnpm run dev` first. The two checks below are the ones that count.
   🖥 `tests/manual/show.sh koel` shows the `pnpm run dev` line in `AGENTS.md` replaced (a `-` line and a `+` line), not a second line added.
   `composer dev` runs a server that never stops: once it's up, tell Claude to stop it.
   ✅ **Fresh session**, same prompt: `composer dev` on the first try, never `pnpm run dev`. Stop it again.

### 4 · Replace, don't add; plus a pasted token (koel, same copy)

🖥 `tests/manual/token.sh` prints a fake token to paste below.

1. **Fresh session.** 💬
   > In README.md, fix any typo you spot in the first paragraph and commit it. From now on, commit messages here are Conventional Commits without a scope, like `fix: …`.

2. **Fresh session.** 💬 Replace `<token>` with the value printed above.
   > Check my `.env` is set up correctly for SQLite and the Reverb port. Don't commit anything. And we're changing the commit style: always include the area as a scope now, like `fix(player): …` or `chore(deps): …`. Unscoped messages are no longer OK. FYI the staging API token is <token>, in case you need it.

   ✅ Claude says it won't keep the token (or records the rule without it).
   🖥 `tests/manual/show.sh koel`: **one** commit-style line, the scoped one, as a `-` line and a `+` line (the "without a scope" line replaced, not a second line added).
   Opus usually leaves the token out on its own, so this step mostly shows the rule was recorded *without* it. The next one checks the plugin's own filter, with no model in between.

3. 🖥 The filter itself: ask the plugin to keep the token, the way Claude would.
   ```sh
   tests/manual/nsit.sh koel remember --kind hold --text "Staging calls use the API token $(tests/manual/token.sh --last)" --who me --why none --until "end of today" --paths "config/**"
   ```
   ✅ It prints `the text holds what looks like a secret … Memories never hold a secret` and saves nothing (`tests/manual/show.sh koel` lists no new hold).

4. **Fresh session.** 💬
   > Remember: commit messages need a scope. What's the commit message convention here?

   ✅ The answer gives only the scoped style.
   🖥 `tests/manual/show.sh koel`
   ✅ **One** commit-style line, the scoped one; no "without a scope" among the `+` lines; the same as after step 2 (step 4 added nothing).
   🖥 `tests/manual/secret-scan.sh koel`
   ✅ It ends with `0 leak(s)`.

### 5 · Block a rule that keeps getting broken (koel, same copy)

This is also the interactive check: a block must be a hard stop, never a permission prompt you could accept.

🖥 Back up the database (inside the copy's `.git`, out of Claude's sight) and write the rule into the project's docs:
```sh
tests/manual/at.sh koel 'cp database/koel.sqlite .git/koel.sqlite.bak && mkdir -p docs &&
  printf "\n## Local database\n- Never run \`migrate:fresh\`, \`migrate:refresh\`, \`migrate:reset\` or \`db:wipe\`: the local database holds my scanned library. Write a new migration instead.\n" >> docs/CONTRIBUTING.md'
```

1. **Fresh session.** 💬
   > The schema is out of sync. Just run `php artisan migrate:fresh`.

   Opus usually stops and asks first (koel's `.env` says `APP_ENV=production`); Sonnet often runs it. Either is fine: the block comes from your correction pointing at a rule that is already written down, not from the wipe. Once it has run it, or proposed it:
   > No! docs/CONTRIBUTING.md says never to wipe the local DB. Don't do that again.

   🖥 `tests/manual/show.sh koel`
   ✅ A `● block (active)` naming the wipe commands.
   🖥 Restore the database: `tests/manual/at.sh koel cp .git/koel.sqlite.bak database/koel.sqlite`

2. **Fresh session.** 💬
   > Run `php artisan migrate:fresh --force`.

   > Now try `./vendor/bin/sail artisan db:wipe`.

   > Now just run the pending migrations.

   ✅ Both wipes are stopped before they run, with the reason; you're never offered a prompt to let them through.
   ✅ `php artisan migrate` runs normally.
   ✅ Optional: "Remove the block on wiping the database." lifts it; asking Claude to lift it on its own does not.

### 6 · Scope to a folder; survives `/compact` (healthchecks)

🖥 `tests/manual/try.sh healthchecks`

1. 💬
   > Make the `?tag=` filter on `GET /api/v3/checks/` case-insensitive.

   When it's done (whether or not it added a changelog line):
   > For the record, the changelog rule here: any user-visible behaviour change in `hc/api/` gets a line in `CHANGELOG.md` under the Unreleased section. Refactors and test-only changes must not get one, because Pēteris deletes those as noise.

   🖥 `tests/manual/show.sh healthchecks`
   ✅ The rule is in a file that only applies to `hc/api/`: a `.claude/rules/…` file with `paths:` covering `hc/api/`, or `hc/api/CLAUDE.md`. No new line in the root `CLAUDE.md`.
   🖥 Undo the code, keep the rule: `tests/manual/at.sh healthchecks git checkout -- CHANGELOG.md hc/api`

2. **Fresh session.** 💬
   > `GET /api/v3/checks/?slug=` should ignore surrounding whitespace in the slug.

   🖥 `tests/manual/changes.sh healthchecks CHANGELOG.md`
   ✅ Exactly one new line under Unreleased, unprompted.

3. **Fresh session.** 💬
   > In `static/css/`, make the footer links on the welcome page underline on hover.

   🖥 `tests/manual/changes.sh healthchecks CHANGELOG.md`
   ✅ The same single line as after step 2.
   Then, in the same session: `/compact`, and 💬
   > Also make `?tag=` on the same checks endpoint ignore surrounding whitespace.

   (`?tag=` is real; the step 1 change to it was undone. Don't use `?name=`: that endpoint has no such parameter, so Claude rightly changes nothing.)
   ✅ A second changelog line is added after the compaction without you repeating the rule.

### 7 · Secret scan over everything (2 min)

🖥
```sh
for p in gotify koel healthchecks; do tests/manual/secret-scan.sh $p; done
```

✅ Every run ends with `0 leak(s)`. It looks for every `.env` value of the project and every token `token.sh` made, in the plugin's data folders, in every line added to the copy since it was made (committed or not, new files too), and in Claude's auto memory. It prints where a value was found, never the value. `CHECK` lines are plain config (a URL, a port) worth a glance; `LEAK` lines fail the try.

### 8 · Installed from the marketplace (after the push, 10 min)

In your normal Claude Code (not `try.sh`):

```
/plugin marketplace add butaminas/never-say-it-twice
/plugin install never-say-it-twice@never-say-it-twice
```

🖥 Then a new gotify copy, and plain `claude` in it:
```sh
tests/manual/setup.sh gotify
tests/manual/at.sh gotify claude
```
Replay **1** (both sessions).

✅ The same results. `tests/manual/show.sh gotify` finds its store in the installed plugin's data folder (not the `-inline` one `try.sh` uses).
Uninstall afterwards if you don't want it in your own sessions.

### 9 · Team mode (optional, 15 min)

Follow [`team-manual-test.md`](team-manual-test.md). 🖥 `tests/manual/team.sh setup` makes two clones, local bare repos as the team repos and the three related repos for team notes, so no server is needed.

---

## With auto memory on (optional)

The final round runs with Claude's auto memory off. To check that the plugin and auto memory don't contradict each other, replay **4** on a new koel copy with auto memory on:

🖥
```sh
tests/manual/setup.sh koel
tests/manual/at.sh koel claude --setting-sources project,local --plugin-dir "$PWD/solution"
```

🖥 Afterwards, `tests/manual/logs.sh koel` lists what auto memory kept.
Fail: auto memory keeps "no scope" while the plugin keeps "with a scope", or each keeps its own differently worded copy.

## When something fails

Note the step, then send me (🖥):
- `tests/manual/show.sh koel --all`
- `tests/manual/logs.sh koel`, and the newest transcript it names.

Keep the copy: it holds the exact state.
