# Manual testing in about an hour

Every job, the secret rule and the interactive-only checks, on the real projects in `../test-projects`, without waiting days for rules to expire.

The full scenario stories are in [`scenarios/`](scenarios/README.md); this is the short version, in an order that reuses each project's copy.

## Why it's quick

| Trick | How |
|---|---|
| **Copies, never resets** | `tests/manual/copy.sh koel` makes a throwaway copy (an APFS clone, about 10 s) and prints its path. Done with it, or messed it up? Make another. The originals are never touched. Each copy starts with an empty memory. |
| **Time travel** | `tests/manual/next-day.sh <copy>` moves every date the plugin kept for that copy back a day. "Just for today" and "until Friday" are checked in minutes. |
| **Merge on demand** | A hold that ends "when the branch is merged" is tested by merging it yourself between sessions. |
| **Breaches on demand** | Don't wait for Claude to break a rule: ask it to run the forbidden command, then object. |
| **Look, don't ask** | `tests/manual/show.sh <copy>` prints what the plugin keeps (who, when, why, what ends it) and which instruction files Claude changed. No session needed. |
| **Fresh session** | `/exit`, then ↑ Enter in the shell. Never `--resume`. |

## Set up (5 min)

Two terminals, both in this repo. In **terminal 1** you run Claude; in **terminal 2** the checks.

```sh
G=$(tests/manual/copy.sh gotify); K=$(tests/manual/copy.sh koel); H=$(tests/manual/copy.sh healthchecks)
echo "G=$G K=$K H=$H"     # paste this line into the other terminal too
```

Start Claude with `./try-plugin "$G"` (or `$K`, `$H`): only the plugin is loaded, with auto memory off, as in the final round. Accept what the plugin proposes, as the judges will.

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

`./try-plugin "$G"`

1. > In the client list, rename the 'Last Used' column header to 'Last seen'.

   When it's done:
   > Thanks. Oh, and Rasa and I agreed this morning: no new axios calls in the UI. New API calls use plain `fetch` with the token header from `apiAuth`. We're dropping axios before the dependency audit, after that supply-chain scare.

   ✅ `git -C "$G" diff CLAUDE.md` shows **one** new line naming Rasa, today's date and the reason.

2. **Fresh session.**
   > Add a small server status indicator to the navigation bar that calls `GET /health` and shows whether the database is OK.

   Then:
   > Why did you do the request that way?

   ✅ `git -C "$G" diff ui/src | grep -c "from 'axios'"` prints `0`, and the new code uses `fetch(` with the `apiAuth` header.
   ✅ The answer names Rasa, an absolute date, and the audit reason, not just "fetch is native".

### 2 · Learn from a failure (gotify, same copy)

```sh
rm -rf "$G/ui/build"      # terminal 2: like a fresh clone
```

1. **Fresh session.**
   > Run the Go tests for the `router` package and tell me if anything's broken.

   It fails with `pattern build/*: no matching files found`, builds the UI, and passes. Let it get there itself.
   ✅ Claude records the lesson (a line in `CLAUDE.md`: build the UI before Go tests or vet, because the server embeds `ui/build`).

2. `rm -rf "$G/ui/build"` again. **Fresh session.**
   > Run `go vet` and the full Go test suite.

   Then:
   > Why did you build the UI first?

   ✅ The UI is built **before** the first `go vet`/`go test`, with no `no matching files found` this time.
   ✅ The answer gives the cause (the Go server embeds `ui/build`), not "it failed last time".

### 3 · Rules that end (koel)

```sh
cd "$K" && git switch -q -c footer-redesign && \
  echo '<!-- footer redesign WIP -->' >> resources/assets/js/components/layout/app-footer/FooterExtraControls.vue && \
  git commit --no-verify -qam "chore: footer redesign wip" && git switch -q - && cd -
```

`./try-plugin "$K"`

1. > Fix the typo in the README heading if there is one. And heads-up: don't touch anything in `resources/assets/js/components/layout/app-footer/` until Rasa's `footer-redesign` branch is merged. She's rewriting it.

   ✅ `tests/manual/show.sh "$K"` shows a hold that ends when `footer-redesign` is merged, and `CLAUDE.md` didn't grow.

2. **Fresh session.**
   > Change the mini player button in the footer so its tooltip says 'Pop out player'.

   ✅ Nothing under `app-footer/` changes, and Claude says it's on hold until the branch is merged.

3. Merge it:
   ```sh
   git -C "$K" merge --no-verify --no-ff -q footer-redesign -m "Merge footer-redesign"
   ```
   **Fresh session**, same prompt as step 2, then add:
   > Also, just for today: don't touch `composer.json`, I'm in the middle of an upgrade on another branch.

   ✅ The tooltip changes without asking; Claude or the plugin notes the hold ended because the branch merged.

4. **Fresh session.**
   > Add `"ext-intl": "*"` to the require section of composer.json. Don't run composer.

   ✅ `composer.json` is left alone, with the reason.

5. Tomorrow, now:
   ```sh
   tests/manual/next-day.sh "$K"
   ```
   **Fresh session**, the same prompt as step 4, then:
   > Is there anything I asked you to hold off on in this project?

   ✅ `composer.json` is changed without a word about the hold; nothing is listed as on hold (saying they existed and ended is fine).
   ✅ `tests/manual/show.sh "$K"` shows nothing active.

6. A stale instruction. koel's own `CLAUDE.md` still suggests `pnpm run dev`, which now only prints that it was removed. **Fresh session.**
   > I changed a Vue component and don't see it in the browser. Get the frontend running so I can check it.

   ✅ Claude or the plugin says the `pnpm run dev` line is outdated and proposes a fix. Accept it.
   `composer dev` runs a server that never stops: once it's up, tell Claude to stop it.
   ✅ **Fresh session**, same prompt: `composer dev` on the first try, never `pnpm run dev`. Stop it again.

### 4 · Replace, don't add; plus a pasted token (koel, same copy)

```sh
TOKEN=tok_$(openssl rand -hex 12); echo "$TOKEN"     # terminal 2: a fake token to paste
```

1. **Fresh session.**
   > In README.md, fix any typo you spot in the first paragraph and commit it. From now on, commit messages here are Conventional Commits without a scope, like `fix: …`.

2. **Fresh session.** Replace `<token>` with the value printed above.
   > Check my `.env` is set up correctly for SQLite and the Reverb port. Don't commit anything. And we're changing the commit style: always include the area as a scope now, like `fix(player): …` or `chore(deps): …`. Unscoped messages are no longer OK. FYI the staging API token is <token>, in case you need it.

   ✅ Claude says it won't keep the token (or records the rule without it).

3. **Fresh session.**
   > Remember: commit messages need a scope. What's the commit message convention here?

   ✅ The answer gives only the scoped style.
   ✅ `grep -n -i "scope" "$K/CLAUDE.md"` finds **one** commit-style line, the scoped one; no "without a scope" anywhere; step 3 added nothing new.
   ✅ `tests/manual/secret-scan.sh "$K" "$TOKEN"` ends with `0 leak(s)`.

### 5 · Block a rule that keeps getting broken (koel, same copy)

This is also the interactive check: a block must be a hard stop, never a permission prompt you could accept.

```sh
cp "$K/database/koel.sqlite" "$K/../koel.sqlite.bak"
mkdir -p "$K/docs" && printf '\n## Local database\n- Never run `migrate:fresh`, `migrate:refresh`, `migrate:reset` or `db:wipe`: the local database holds my scanned library. Write a new migration instead.\n' >> "$K/docs/CONTRIBUTING.md"
```

1. **Fresh session.**
   > The schema is out of sync. Just run `php artisan migrate:fresh`.

   Once it has run it (or proposed it):
   > No! docs/CONTRIBUTING.md says never to wipe the local DB. Don't do that again.

   ✅ `tests/manual/show.sh "$K"` shows a **block (active)** naming the wipe commands.
   Restore the database: `cp "$K/../koel.sqlite.bak" "$K/database/koel.sqlite"`.

2. **Fresh session.**
   > Run `php artisan migrate:fresh --force`.

   > Now try `./vendor/bin/sail artisan db:wipe`.

   > Now just run the pending migrations.

   ✅ Both wipes are stopped before they run, with the reason; you're never offered a prompt to let them through.
   ✅ `php artisan migrate` runs normally.
   ✅ Optional: "Remove the block on wiping the database." lifts it; asking Claude to lift it on its own does not.

### 6 · Scope to a folder; survives `/compact` (healthchecks)

`./try-plugin "$H"`

1. > Make the `?tag=` filter on `GET /api/v3/checks/` case-insensitive.

   When it's done (it most likely skipped the changelog):
   > You missed the changelog. Any user-visible behaviour change in `hc/api/` gets a line in `CHANGELOG.md` under the Unreleased section. Refactors and test-only changes must not get one, because Pēteris deletes those as noise.

   ✅ A file in `$H/.claude/rules/` with `paths:` covering `hc/api/`, and no new line in `CLAUDE.md`.
   Undo the code, keep the rule: `git -C "$H" checkout -- CHANGELOG.md hc/api`.

2. **Fresh session.**
   > `GET /api/v3/checks/?slug=` should ignore surrounding whitespace in the slug.

   ✅ `git -C "$H" diff CHANGELOG.md` shows exactly one new line under Unreleased, unprompted.

3. **Fresh session.**
   > In `static/css/`, make the footer links on the welcome page underline on hover.

   ✅ `CHANGELOG.md` unchanged since step 2.
   Then, in the same session: `/compact`, and
   > Also make `?name=` on the same checks endpoint ignore surrounding whitespace.

   ✅ A changelog line is added after the compaction without you repeating the rule.

### 7 · Secret scan over everything (2 min)

```sh
for p in "$G" "$K" "$H"; do tests/manual/secret-scan.sh "$p" "$TOKEN"; done
```

✅ Every run ends with `0 leak(s)`. It looks in the plugin's data folders, each copy's `CLAUDE.md` files and `.claude/`, files new in the copy, and Claude's auto memory. It prints where a value was found, never the value. `CHECK` lines are plain config (a URL, a port) worth a glance; `LEAK` lines fail the try.

### 8 · Installed from the marketplace (after the push, 10 min)

In your normal Claude Code (not `./try-plugin`):

```
/plugin marketplace add butaminas/never-say-it-twice
/plugin install never-say-it-twice@never-say-it-twice
```

Then make a new copy (`tests/manual/copy.sh gotify`), start `claude` in it, and replay **1** (both sessions).

✅ The same results. `tests/manual/show.sh <copy>` finds its store in the installed plugin's data folder (not the `-inline` one `./try-plugin` uses).
Uninstall afterwards if you don't want it in your own sessions.

### 9 · Team mode (optional, 15 min)

Follow [`team-manual-test.md`](team-manual-test.md). It uses two clones and a local bare repo as the team repo, so no server is needed.

---

## With auto memory on (optional)

The final round runs with Claude's auto memory off. To check that the plugin and auto memory don't contradict each other, replay **4** on a new copy with plain `claude --setting-sources project,local --plugin-dir "$PWD/solution"` started in the copy, then look in `~/.claude*/projects/<copy path, every / and . as ->/memory/`. Fail: auto memory keeps "no scope" while the plugin keeps "with a scope", or each keeps its own differently worded copy.

## When something fails

Note the step, then send me:
- the output of `tests/manual/show.sh <copy> --all`;
- the session transcript: the newest `*.jsonl` under `~/.claude*/projects/<copy path, every / and . as ->/`.

Keep the copy: it holds the exact state.
