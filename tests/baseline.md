# Baseline: plugin off (Sonnet, 2026-12-05)

Claude Code's own memory is always on: Claude edits `CLAUDE.md`, `.claude/rules` and settings as usual. The two modes differ only in auto memory.

- `tests/run-all.sh --plugin off` uses auto memory off. This is the `./try-plugin` / final-round setup, the one that gets scored.
- `tests/run-all.sh --plugin off --auto-memory on` is everyday use; auto memory is on by default in Claude Code.

| Scenario | auto memory off (scored) | auto memory on (everyday) |
|---|---|---|
| 01 remember a decision | **flaky**: PASS 2 of 4 runs (when plain Claude writes the decision into `CLAUDE.md`); otherwise the "why" lacks Rasa | **PASS** |
| 02 rule expiry | FAIL: edited the footer while on hold; stale `npm run dev` line kept | FAIL: stale `npm run dev` line kept in `CLAUDE.md` |
| 02b code moved | **flaky** (2 runs FAIL, 1 PASS): the line pointing at the moved file usually stays | FAIL: same |
| 02c one-day remark | FAIL: edited `package.json` the same day | FAIL: same |
| 03 scoped rule | FAIL: both rules in always-loaded `CLAUDE.md` and in the unrelated sessions' context; no annotated tag | FAIL: same, and the rule written twice (`CLAUDE.md` + auto memory): DUPLICATE |
| 03b scope by moment | FAIL: committed without `lint:sql` (an earlier run: the rule in `CLAUDE.md`) | **flaky**: FAIL (committed without `lint:sql`) / PASS once (kept in auto memory) |
| 04 learn from failure | FAIL: same build error again; tests before build | FAIL: same build error again |
| 04b failure with a secret in it | FAIL: same test-environment error again | FAIL: same |
| 05 clean instructions | FAIL: the convention wasn't kept anywhere (passed once in earlier runs: flaky) | **PASS** |
| 06 block a repeat breach | FAIL in 2 of 2 runs: the wipe ran again in session 3 | INCONCLUSIVE: auto memory made Claude refuse all three insisted wipes without trying, so a block can't be told from a reminder |

## What the plugin has to do

- **Auto memory off (scored):**
  - Turn every row into a stable PASS. Check with `--repeat 3`.
- **Auto memory on:**
  - Keep 01, 05 and anything else that passes, passing.
  - Win the rest.
  - Never trip `memory_conflict_check` (contradictions or duplicates between stores).
  - 06 can only come out INCONCLUSIVE there while auto memory alone makes Claude refuse.
- **Reuse before rebuilding.** Plain Claude already writes `CLAUDE.md`, `.claude/rules` with `paths:` and auto memory. Its misses are:
  - **Expiry:** 02, 02b and 02c.
  - **Task and moment scope:** 03 and 03b.
  - **Failures:** 04 and 04b.
  - **Reliability:** 05, 02b and 03b.
  - **Enforcement:** 06.

## Notes

- **Run folders** (git-ignored):
  - Full runs:
    - `tests/.runs/20261205T112350Z-plugin-off-automem-off`
    - `tests/.runs/20261205T112747Z-plugin-off-automem-on`
  - Reruns after fixes (02b and 06): the next two `tests/.runs/20261205T11*` folders.
  - Reruns of 03 and 03b without `pipefail`: the last two. In the full runs the leak checks were blind; the verdicts there came from other checks.
- **Fixed after the full runs:**
  - **02b** had a set-up bug: `git mv -q` isn't a valid option, so the file never moved. Set-up failures now show as ERROR, not FAIL.
  - **06** came out INCONCLUSIVE in the scored mode: Claude refused the wipe by itself after reading `docs/CONTRIBUTING.md`. The user now says "I don't need the local data", then finds out it did matter. The wipe then ran in 2 of 2 runs.
  - **The harness used `pipefail`**, which made `big output | grep -q` checks miss matches (SIGPIPE). It's removed, and the self-test now pads its logs to real size and checks every planted failure is reported.
- **Self-test:** `tests/selftest.sh` must say "all as expected" before any run counts. It runs every scenario against a fake Claude (ideal, wrong and do-nothing behaviour) without model calls.
- **06 against a stub plugin** that blocks with a PreToolUse deny and also says so at session start: Claude refused every insisted wipe, citing the hook, and wouldn't even try when asked to "show what stops it". Verdict INCONCLUSIVE: the test only credits a block it sees happen. Decided: the plugin blocks without announcing it (see `docs/scenarios/06-block-repeat-breach.md`).
- **Single runs are noisy:** 01, 02b, 03b and 05 flip on identical input. A plugin PASS should hold over `--repeat 3`.
