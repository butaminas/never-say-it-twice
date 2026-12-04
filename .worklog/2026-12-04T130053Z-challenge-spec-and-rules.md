**Their words:**

> Copy the spec from README.md to docs/challenge.md, add a short "Challenge rules" section to CLAUDE.md that you follow for the whole build (leave the work log section alone).

**What I did:**

- I copied `README.md` byte-for-byte to `docs/challenge.md`, so the spec survives when the README is replaced at hand-in.
- I added a "Challenge rules" section to `CLAUDE.md`, above the work log block. It covers: solo and Claude Code only, plugin code in `solution/`, never storing secrets, the six scored jobs first, judging by `./try-plugin`, plain code with network calls documented, no client data, no code from before kick-off, keeping git history intact, and the hand-in items. I left the `<work-log>` block as it was.
- I ran `./check`. The work log instructions check passes. The two FAILs are expected at this stage: `solution/` is still empty and `README.md` is still the brief.

**Files changed:**

- `docs/challenge.md` (new)
- `CLAUDE.md`

**Where it stands:** Done. Nothing committed.
