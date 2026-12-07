# Final check: full live suite, Fable audit, fixes

**Their words:**

> I think we are ready. All my testings pass and I already made the demo video.
> Do you want to run one final check, see if readme is up to date and we haven't missed anything from the docs/challenge.md requirements?
> Maybe another fable verification run, since we have time, just to be sure.

**What I did:**
- Ran the full live scenario suite with Opus: 9 PASS, 04b INCONCLUSIVE (Opus avoids that set-up, as in earlier runs), 04 FAIL. I traced the 04 failure to the scenario, not the plugin: session 1 changed package.json so `npm test` builds the UI and rewrote the lesson to say so, then the scenario reverted package.json for its fresh checkout. Reran 04 twice: both PASS.
- A Fable agent audited the repo against docs/challenge.md, read-only. It reported:
  - **Blocking:** a weak `.env` value glued to a flag (`mysql -phunter2`) got past the secret filter into the store and into lesson lines. The repo is private.
  - **Should fix:** the reason check refused short natural rewordings; Node lookup missed fnm, asdf and mise; README gaps (NSIT_TRANSCRIPT, no-node-notice, lock and team files, session file contents, the full git command list, auto-approved nsit commands); design docs that contradict the README.
  - **Nits:** the help text, plus a worklog entry from 2026-12-04 naming two other projects of mine.
- Reproduced the leak myself and fixed it in secrets.js. A unit test and an end-to-end test both fail without the fix.
- Made the reason check accept the same word in another form and ignore filler words, and raised the transcript read to 16 MB. The Jonas guess is still refused.
- Added fnm, asdf and mise to both Node lookups. Updated the README and the help text, and marked the two design docs as historical.
- 168 unit tests pass and `./check` is clean. Pushed as 531e298. A live re-check with Opus passed scenarios 01, 05, 06 and 07.
- Did not change the repo's visibility; that is the person's call.

**Files changed:** solution/lib/{secrets,heard,cli}.js, solution/hooks/run.sh, solution/scripts/nsit, tests/unit/secrets.test.mjs, tests/unit/ends-and-reasons.test.mjs, README.md, docs/team-memory.md, docs/development-plan.md

**Where it stands:** done. Left for the person: make the repo public, test the marketplace install, and decide whether the 2026-12-04 worklog entry naming two other projects is a problem (I can't edit old entries).
