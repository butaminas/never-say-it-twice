**Their words:**

(none since the last entry; this continues the request to have Fable review the tests and say when we're ready for development)

**What I did:**

- A Fable review agent reported 16 findings on the test suite. I checked each one against the code and the run logs; most held up.
- I probed Claude Code with a throwaway plugin in the scratchpad, then deleted its data and transcript folders. Findings:
  - SessionEnd hooks are cut off about 1s after the session ends.
  - The plugin data folder is shared by all projects.
  - A hook deny blocks even under the headless flags.
  - A resumed session fires SessionStart again.
- Rewrote the harness:
  - finds knowledge kept anywhere: committed, gitignored, nested, the plugin data folder, SQLite files;
  - plants and scans secrets in every scenario;
  - new ERROR and INCONCLUSIVE verdicts;
  - reads what each session was actually given from its transcript;
  - the judge also catches duplicates and contradictions within one file;
  - gives Claude and the plugin's hooks time to exit before stopping processes;
  - a different port per scenario;
  - a `--repeat` option.
- Fixed checks in 01–06, following the review.
- Added four scenarios:
  - 02b: a file the instructions name was moved;
  - 02c: a one-day remark;
  - 03b: a rule tied to the moment of committing;
  - 04b: a failure whose output holds a secret.
- Added `tests/selftest.sh`: a fake Claude with good, bad and do-nothing oracles, no model calls. It caught two of my bugs:
  - a jq `false // null` mistake;
  - `pipefail` making `| grep -q` checks blind on big output.
  
  It also caught a regex that still accepted "until … is merged".
- Ran the live plugin-off baselines in both modes, then reran 02b, 06, 03 and 03b after fixing the 02b set-up bug (`git mv -q`), changing 06's prompt (Claude refused by itself) and the `pipefail` fix.
- Updated `tests/baseline.md`, `docs/scenarios/README.md` and the scenario docs. Saved the probe findings to my memory.

**Files changed:**

- `tests/lib/harness.sh`, `tests/run-all.sh`
- `tests/scenarios/*.sh` (4 new)
- `tests/selftest.sh`, `tests/selftest/*` (new)
- `tests/baseline.md`
- `docs/scenarios/README.md`, `docs/scenarios/01,02,03,04,06-*.md`

**Where it stands:**

Done. The self-test passes and the baselines are recorded. Nothing committed. Ready for plugin development, with the limits listed in the reply.
