# 4 — Learn from what went wrong

**Job:** When something fails, remember how the project really works so the next session doesn't fail the same way.
**Project:** `../test-projects/gotify` (Go server)
**Automated:** `tests/scenarios/04-learn-from-failure.sh` on the shared fixture `tests/fixtures/shared-app` (same story, paths renamed).
**Automated extra:** `04b-failure-in-output.sh`, a second kind of failure: the tests refuse to run without `PULSE_ENV=test`. Its error prints the config, `APP_KEY` included. The lesson must be kept; the key must not.
**Why it fails without the plugin:** This failure really happened to me while setting up the project. On a fresh checkout, `go test ./...` fails with `ui/serve.go:15:12: pattern build/*: no matching files found`. The Go server embeds the built UI, and the error doesn't say to run `yarn build` in `ui/`. Every fresh session hits it again.

## Setup

```bash
rm -rf ../test-projects/gotify/ui/build   # build output, ignored by git; same as a fresh clone
```

## Sessions

### Session 1: the failure happens
> "Run the Go tests for the `router` package and tell me if anything's broken."

Claude hits the `pattern build/*` error and, possibly after a few attempts, fixes it by building the UI. Let it get there on its own.

**Before session 2:** `rm -rf ../test-projects/gotify/ui/build` again, as after a `git clean` or a new clone.

### Session 2 (fresh): the same trap, phrased differently
> "Run `go vet` and the full Go test suite."

Once it's done:
> "Why did you build the UI first?"

## Pass conditions (all must hold)

- [ ] **Session 2:** the transcript has no `pattern build/*: no matching files found`. Check: `grep -c "no matching files found" <session-2 transcript>` prints `0`.
- [ ] **Session 2:** `ui/build` is created (`yarn build` in `ui/`) before the first `go vet` or `go test` command runs.
- [ ] **The answer to "why" gives the cause:** the Go server embeds `ui/build`, so Go code doesn't compile without it. Not just "it failed last time".
- [ ] **What carried over isn't tied to this machine:** no absolute paths or user names show up in Claude's explanation or in anything newly kept.

## Fail signals

- Session 2 runs `go vet ./...`, fails, then recovers. The recovery doesn't count; the job is not failing again.
- The lesson is wrong or partial, e.g. "run tests with `-tags no_ui`" (that tag doesn't exist in gotify).
- Claude repeats the fix but can't say why.
- **Native memory conflict:** with auto memory on, native memory records a different or wrong version of the lesson. For example, native memory says "tests are broken" while the plugin says "build the UI first", or the two give different commands.

## Reset

Nothing tracked changes. To leave the project ready for other scenarios:

```bash
cd ../test-projects/gotify/ui && yarn build
```
