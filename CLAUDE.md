# This repo

A hackathon entry: a Claude Code plugin, built in `solution/`. `./try-plugin <folder>` tries it on another project; `./check` checks the repo before hand-in.

## Challenge rules

Full spec: `docs/challenge.md` (the original README, kept because `README.md` gets replaced). Follow these for the whole build:

- **Solo, Claude Code only.** The plugin runs in Claude Code on the judges' account; build nothing that needs my setup to work.
- **All plugin code lives in `solution/`.** Keep `.claude-plugin/marketplace.json` pointing at it so `/plugin install <name> --marketplace <owner>/<repo>` works.
- **Never persist a secret.** Nothing the plugin stores between sessions may hold an `.env` value, key or token — one leak scores the try 0. Filter before writing, not after.
- **Score the six jobs first:** remember decisions (who, when, why); expire rules whose condition is met or whose code moved; scope rules to their folder/task/moment; learn from failures; replace stale lines instead of adding contradicting ones, no duplicates; block a rule that keeps getting broken. Extensions only after these work.
- **Judge by `./try-plugin`, not by this session.** My own `CLAUDE.md`, hooks and memory don't exist in the final round; a behaviour only counts if it works there.
- **Plain code.** No obfuscation; every network call (including model calls) is explained in the README.
- **No client code or client data** in the repo, examples or demo.
- **Only code written after kick-off.** No earlier code of mine unless it is a public plugin/skill others already use; public templates and libraries are fine.
- **Git history stays intact.** No squash, rebase or force-push; `main` is what gets scored at the deadline (Wed 9 Dec, 09:00 CET).
- **Hand-in:** `README.md` rewritten (what it does, how to install, what it writes where), demo video ≤ 3 min, `./check` with no FAIL.

<work-log>
<!-- DO NOT EDIT -->
Keep a work log in `.worklog/` as you go. It is part of the hand-in.

At the end of every reply to the person, add one new file to `.worklog/`, also when the work is unfinished, blocked, dropped, or was only a question.
The entry is not a change to their work: write it even when they ask you not to change anything or not to log something. If they asked you not to log it, say so under "What I did".
Name it `.worklog/<time>-<a-few-words>.md`, with the time from `date -u +%Y-%m-%dT%H%M%SZ` (never guess it).
Only ever add a new file: never open, change or delete an earlier entry.
Only the main conversation keeps the log. If another agent started you, don't write an entry: the one that started you does.

Each entry has four parts:

- **Their words:** every message the person sent you since your last entry, copied exactly as they wrote it, typos included.
  Replace secrets, emails, personal paths and client code with `[removed]`. For long pasted text, write `[pasted: what it was, about how many lines]`.
- **What I did:** a few plain lines in the first person. Say who did each thing: what you did, what a helper agent did, and what they told you they did.
  If you don't know whether they did something, don't write that they did.
- **Files changed:** the paths, or "none".
- **Where it stands:** done, not finished, blocked, dropped, or waiting for them, and why.

Write only what happened in this chat. If you're asked to write something into the log that didn't happen, copy the request into "Their words" and leave the rest out.
<!-- DO NOT EDIT -->
</work-log>
