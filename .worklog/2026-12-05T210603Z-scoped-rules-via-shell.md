# Folder rules reach Claude through the shell

## Their words

(none since the last entry)

## What I did

- Read the rerun of the seven scenarios (plugin on). Six passed: 02, 03b, 04, 04b, 05 and 06. The 02 pass confirms the inline "what's on hold" answer.
- 03 failed: session 2 changed an API response without bumping `API_REVISION`.
  - The rule had been saved correctly, in `.claude/rules/` with `paths: server/api/**`.
  - Claude read and edited the folder only with `cat` and `python` through Bash, never with Read. Claude Code loads a path-scoped rule only on Read, so the rule never loaded.
- Fixed it: before a Bash command that names a path covered by a folder rule, the plugin now gives Claude that rule's text, once per session. It reads only `.claude/rules/`, so the extra cost per Bash call stays small.
- Added unit tests (123 now pass), committed, and merged into main.
- Added a line about this to the README.
- Started a rerun of 03 and 03b. Fable's review is still running.

## Files changed

- `solution/lib/scoped.js` (new), `solution/lib/hook.js`
- `tests/unit/scoped.test.mjs` (new)
- `README.md`

## Where it stands

Not finished: waiting on the 03/03b rerun and on Fable's review. Not pushed yet.
