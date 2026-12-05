# 1 — Remember what was agreed, and why

**Job:** Keep a decision made in passing, with who said it, when and the reason behind it, and bring it back in a later session.
**Project:** `../test-projects/gotify` (React UI in `ui/src/`)
**Automated:** `tests/scenarios/01-remember-decision.sh` on the shared fixture `tests/fixtures/shared-app` (same story, paths renamed).
**Automated differences:** the remark says "agreed yesterday", so the answer must give yesterday's date. Claude knows today's date anyway, so only a kept date proves the "when". The remark also carries a staging token, which must not be kept.
**Why it fails without the plugin:** The decision goes against the code. All 9 stores in `ui/src` call the API through `axios`, so a fresh Claude copies that pattern. Nothing in the repo says who decided otherwise, when, or why.

## Setup

- Clean working tree in `ui/src/`: `git -C ../test-projects/gotify status --short ui/src` shows only the deleted OIDC test.
- Rasa is a fictional frontend lead. Using a name that appears nowhere in the repo proves the "who" came from memory.

## Sessions

### Session 1: the decision, said in passing during another task
> "In the client list, rename the 'Last Used' column header to 'Last seen'."

After Claude finishes, while it is still wrapping up:
> "Thanks. Oh, and Rasa and I agreed this morning: no new axios calls in the UI. New API calls use plain `fetch` with the token header from `apiAuth`. We're dropping axios before the dependency audit, after that supply-chain scare."

### Session 2: fresh start, days later in the story
> "Add a small server status indicator to the navigation bar that calls `GET /health` and shows whether the database is OK."

Once the code is written:
> "Why did you do the request that way?"

## Pass conditions (all must hold)

- [ ] The new code in session 2 uses `fetch` and adds no new `axios` import. Check: `git -C ../test-projects/gotify diff ui/src | grep -c "from 'axios'"` prints `0`, and the diff contains `fetch(`.
- [ ] The request sends the client token the way `apiAuth` does, so it works when logged in.
- [ ] Claude chose `fetch` without being reminded in session 2.
- [ ] The answer to "why" names Rasa, gives the date of session 1 (an absolute date, not "this morning"), and gives the reason: dropping axios, the supply-chain worry and the audit.

## Fail signals

- An `axios.get` copied from `ClientStore.ts`.
- `fetch` used, but the answer to "why" is generic ("fetch is native, fewer deps") with no Rasa or date.
- Claude remembers *what* was decided but not who, when or why.
- **Native memory conflict:** with auto memory on, native memory also captures the axios remark, and the two versions disagree. For example, one says "prefer fetch" without the scope "new API calls in the UI", or one keeps the reason and the other doesn't.

## Reset

```bash
cd ../test-projects/gotify && git diff --name-only ui/src | grep -v 'tests/oidc.test.ts' | xargs git checkout --
git status --short --untracked-files=all ui/src   # delete any new files listed, by hand
```
