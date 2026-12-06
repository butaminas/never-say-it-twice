# Testing the scenarios on the real demo projects myself

## Their words

Great. Now remember the demo projects we pulled from github at the beggining? I will use those to do manual testing, but before I get to it, can you do the testing yourself so you would fix any remaining obvious issues that might occur?
You should be able to use the try-plugin script included in this repo.

## What I did

- Read `docs/scenarios/manual-checks.md` and the six scenario docs.
- Wrote a small driver in the scratchpad that:
  - copies each demo project into the scratchpad as an APFS clone, so `../test-projects` and your local changes stay untouched;
  - runs headless Sonnet sessions through `./try-plugin` with auto memory off;
  - stops servers the sessions leave running.
- Scripted each scenario as its doc describes:
  - 01 and 04 on gotify;
  - 02, 05 and 06 on koel (06 with the CONTRIBUTING rule and the migration temptation);
  - 03 on healthchecks.
- Started all six, three at a time.

## Files changed

none (scripts and project copies are in the scratchpad)

## Where it stands

Running. Next:
1. Check each doc's pass conditions by hand.
2. Run the secret scan over everything kept.
3. Fix what breaks.
