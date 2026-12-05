**Their words:**

"Then I think it should be shared. That's the biggest problem I encounter in my day to day, especially when everyone is in a rush, doing a lot of work with AI - no one reads notices, sometimes people even work on few features at the same time! So we need to make sure, that the blocks are shared and if the block is no longer relavent, anyone from the team can remove it.

As for sharing, I think this should be optional, better yet, if this plugin would have some configuration where you could enable it. AI can't detect if you have a team and even if you do, it doesn't mean you want this to work in teams mode."

**What I did:**

- Recorded both decisions in `docs/team-memory.md`.
  - **Blocks are shared, and anyone on the team can remove one.**
    - A block is stored as a memory that syncs like any other.
    - The refusal message says who added the rule and when, and how to remove the block.
    - A block ends when its rule ends.
    - The plugin's own commands and git on the team repo can never be blocked, so a bad block can't lock the team out.
    - Blocks only match the action that was actually breached.
  - **Team mode is off by default and turned on by configuration**, once per machine, with the team repo URL. The plugin never guesses there is a team. Once it's on, team memories are shared without asking each time. I wrote that down as my reading of their answer.
- Updated my memory note on the team direction.
- Committed the design doc on `main`; nothing pushed.

**Files changed:**

- `docs/team-memory.md`

**Where it stands:**

The design is agreed and ready for the development plan. Team sync is built after the six jobs pass; the storage is structured for it from day 1.
