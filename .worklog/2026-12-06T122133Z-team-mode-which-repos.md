# Team mode: which repos are shared

## Their words

I figured we have one gap on the team mode.
Perhaps I want it to work with specific repos, not all the repos I ever work with.
For example, I might use the same account for multiple, unrelated projects.

I think we don't handle this in any way right now. How should we? Project memories defining all related repos? Configuration in the plugin itself? Automatic detection of some sort?

## What I did

- Checked `solution/lib/team.js` and `hook.js`. A project is shared only when the team repo's `team.json` lists its origin; `nsit team connect` adds it. Other projects stay on this machine.
- Listed the real gaps:
  - only one team repo per account;
  - every unrelated project still gets the team-mode line, a clone check, and a fetch every 10 minutes.
- Recommended:
  - keep membership in the team repo's `team.json`, with optional org patterns;
  - allow several team repos;
  - stay silent in unrelated projects.
- Asked whether to build it.

## Files changed

none

## Where it stands

Waiting for them to decide.
