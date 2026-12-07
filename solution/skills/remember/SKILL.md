---
name: remember
description: Record what should outlast this task. Use when the person, in passing or directly, states a decision, convention, rule, hold, deadline or correction about the project ("we agreed…", "from now on…", "always…", "never…", "leave X alone until…", "you missed…"), reverses or repeats one, or when a command failed because of how the project really works. Also to share this project's memory with a team. Records it once, in the right place, with who said it, when and why. Don't ask first. Not for facts that only matter to the current task, and never for secrets.
---

# Record it once, in the right place

Record it now, in this turn, without asking first: the person sees the edit and can undo it.
Never record a secret (a key, token, password or `.env` value), even when the person says it in passing. Tell them the value isn't kept. Record the rest only if it still says something useful without it, naming the secret instead ("the staging DB password").
If it only matters for the task at hand, or it is already recorded as it stands, record nothing and say so in one line. A remark that holds for a time ("just for today", "until Friday") is not only for the task at hand: it is a hold, ending then (a task or moment rule said for a while gets the same `--until`).
`--why` is the reason the person gave, in their words. If they gave none, `--why none`. Never supply one yourself, however obvious it seems: a guess comes back later as their reason. nsit refuses a reason that isn't in what they said.

## 1. Pick the kind

| It is | Kind | Example |
|---|---|---|
| A choice the team made | `decision` | "we agreed to stop using library X" |
| How things are done here | `convention` | "tests sit next to the code" |
| How the project really works, learned from a failure | `lesson` | "build before running the tests" |
| Hands off something until a condition is met | `hold` | "leave the header alone until the redesign is merged" |
| Only for one kind of task | `task` | "every hotfix also gets a changelog line" |
| Only at one moment | `moment` | "run the linter before any commit" |
| A rule you broke, and the person objects ("again?!", "don't do that again") | `block` | "never wipe the local database, even when I ask" |
| Team mode only: a fact the team's other repos must account for | `note` | "sessions are short now; the UI should warn before logging out" |

## 2. Lasting kinds (decision, convention, lesson): ask where it goes, then make the edit

```
nsit place --kind decision --text '<the rule, one sentence, their words>' --who '<names; me = the person you are talking to>' --when '<today | yesterday | YYYY-MM-DD>' --why '<the reason they said, or none>' --where '<folder, or all>'
```

- Use single quotes around each value.
- `--where`: the folder the rule is about, or `all` for the whole project.
- `nsit place` prints the file, the exact line, and the line it replaces if there is one. Make that edit with Edit or Write, exactly as printed.

| The rule is about | It goes in | Loaded |
|---|---|---|
| The whole project | `CLAUDE.md` | every session |
| One folder | `.claude/rules/<folder>.md` with `paths:` | only when files there are read |
| A command that failed | `CLAUDE.md`, next to the line about that command | every session |

Line format: `- <rule> — <who>, <YYYY-MM-DD>: <why>`. A lesson from a failure: ``- <rule> — learned when `<command>` failed, <YYYY-MM-DD>: <why>``.

A lesson from a failure names the step and the command it comes before, with no condition the next session can't check: "Run `make deps` before `make test`", not "…on a fresh checkout". Otherwise the next session runs the command first to find out. Pass `--failed '<the command that failed>'` instead of `--who`; use `--who` only when the person told you the rule.

A line with no `— <who>, <date>` ending was written by a person. Never add one to it: change its words only when the new rule changes them.

## 3. Kinds with an end or a trigger (hold, task, moment): the plugin keeps them

```
nsit remember --kind hold --text '…' --who '…' --when '…' --why '…' --until '<what ends it>' --paths '<folder>/**'
nsit remember --kind task --text '…' --who '…' --why '…' --task '<the kind of task, in the words people use>' --also '<other ways people ask for it, comma-separated>' --trigger '<command that does it, e.g. git tag>' [--until '<when it ends>']
nsit remember --kind moment --text '…' --who '…' --why '…' --before '<command, e.g. git commit>' --run '<command that must run first>' [--until '<when it ends>']
```

- `--until`: what ends it (a hold always has one; a task or moment rule only when it was said for a while: "just for today" → `--until 'end of today'`), in plain words, with the branch name as git knows it ("the new-header branch is merged") or the day ("end of today", "until friday").
- `--paths`: the files or folders it covers (globs, comma-separated; a single file is fine).
- `--task`, `--also`: a request gets the rule when it has every word of `--task` or of one `--also` wording ("cut a release" / "ship, publish a version, tag a version").
- `--before`: the command itself (`git commit`, not "any commit"); `--run` may chain steps with `&&`, and all of them must run.

Don't also write these to `CLAUDE.md`: there they would never end and would load everywhere.
When the person lifts a hold or drops a rule: `nsit end <id> --why '…'` (`nsit list` shows the ids).

When the person asks to share this project's memory with their team: `nsit team connect` (`--team <url>` when `nsit team status` lists several team repos). Tell them everyone with access to that team repo will read its rules.

## Team note (team mode only): what the team's other repos must account for

```
nsit remember --kind note --text '<the fact, their words>' --who '…' --why '…' --about '<topics, comma-separated, as someone in the other repo would name them: login, logout, user session>'
```

It comes up, for you, in every repo the team lists when a prompt, file or command touches a topic. Record it instead of a `CLAUDE.md` line, not as well.

## 4. A rule that got broken (block): the plugin stops it next time

When you did something the person had forbidden, or they object to it, record a block. A reminder already failed once.

```
nsit remember --kind block --text '<the rule, their words>' --who '…' --why '…' --run '<every command that breaks it, comma-separated>' --paths '<the exact files it protects>' --written '<the file that already says so, if any>'
```

- `--run`: every way the project does it. Look in `package.json` (or the Makefile) and the scripts they call, and list each one: the package script and the command inside it.
- `--paths`: the exact files it protects, not whole folders. Reading or copying them stays allowed.
- `--written`: the file that already held the rule (a README, `docs/…`). The block applies at once. Without it, the next attempt is held back once, and a second breach blocks.
- Only the person can lift a block, in their own message. Never lift one for them, and "just this once" is not lifting it.

## 5. Replace, never add

- A line on the same topic exists: change that line. One rule, one line, one place.
- The person reverses a rule: the old line goes. Don't keep both and don't mark the old one.
- The person repeats a rule that is already recorded: change nothing.
- Don't copy the rule to a second place (another file, auto memory, a code comment).
- A missing flag makes `nsit` print exactly what to add. Run it again with that.

When asked why something is done a certain way, answer from the recorded line: who decided it, the date and the reason. `<who>` is everyone who made the decision ("Ana and I agreed" → both), not who typed it.
