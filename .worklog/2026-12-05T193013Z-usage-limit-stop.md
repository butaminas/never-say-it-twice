# Stopped at the usage limit

## Their words

(none since the last entry)

## What I did

- Read the result of the full scenario run with the plugin on, on main at c26bc73.
- Passed: 01, 02b and 02c.
- Errored: 02, 03, 03b, 04, 04b, 05 and 06. Each stopped partway with "You've hit your 5-hour limit · resets 10:50pm (Europe/Vilnius)". These ERRORs say nothing about the plugin.
- Stopped the Fable review agent I had started, so it wouldn't spend more usage. It had not written its report.

## Files changed

none

## Where it stands

Blocked by the usage limit, which resets at 22:50 Europe/Vilnius. Then:

- Rerun `tests/run-all.sh --plugin on --only 02,03,03b,04,04b,05,06`, mainly to confirm the 02 fix (the inline answer to "what's on hold").
- Restart the Fable review of `git diff 5f6410c..c26bc73 -- solution/`.
