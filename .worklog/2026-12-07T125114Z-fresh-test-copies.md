**Their words:**

Can you reset all test projects so I could do all the tests again?

**What I did:**

- I didn't touch the originals in `../test-projects`. With `tests/manual/setup.sh` I made new copies of gotify, koel and healthchecks, and the helpers now point at them.
- With `tests/manual/team.sh setup` I made a new team set for step 9.
- I checked the new copies:
  - each has no plugin store yet and no changed instruction files;
  - koel has no `footer-redesign` branch and no database backup.
- The new copies sit in new folders, so the plugin treats them as new projects: none of this morning's rules carry over. I left the old copies where they are.

**Files changed:** none in the repo; new copies under the manual-test temp folder.

**Where it stands:** Done. Ready for a full manual run from step 1.
