# never-say-it-twice

**A project memory for Claude Code. Say it once; Claude keeps it, in the right place, for as long as it's true.**

You agree something with a colleague, put a folder on hold, correct Claude, or watch it trip over the same build step again. Next session, it's all gone and you explain it again. This plugin listens while you work, records what matters once (with **who** said it, **when** and **why**), and brings it back only where it applies. It ends rules whose time is over, and it stops a command that keeps breaking a rule.

▶️ **Demo (3 min):** https://youtu.be/Hcx-uoM3_W0

The understanding is done by Claude in your session. The plugin adds hooks, a skill and a small CLI around it. It calls no model and no service of its own.

| Without the plugin | With it |
|---|---|
| Monday you mention: *"Rasa and I agreed: no new axios calls, we're dropping it before the dependency audit."* Tuesday, in a fresh session, Claude copies `axios` from the nearest file. | Tuesday, Claude writes `fetch`. Ask why: *"Rasa and you agreed on 7 Dec: axios is being dropped before the dependency audit."* |
| *"Don't touch the footer until Rasa's redesign branch is merged."* Forgotten tomorrow, or kept forever. | Footer edits are refused while the branch is open. Once it's merged, the hold ends by itself. |
| Claude wipes your local database. You object. Next week it does it again. | The second time, the command is stopped before it runs. Every spelling of it. |

## Install

Requires Claude Code and **Node.js 22 or newer** (tested on 22.0 through 26).

```
/plugin marketplace add butaminas/never-say-it-twice
/plugin install never-say-it-twice@never-say-it-twice
```

Start a new session in your project. Nothing needs configuring: it runs in **solo** mode.

> **Solo or team?** Some Claude Code versions ask for **Mode** and **Team memory repos** during install; others pick the default (`solo`) without asking. Either way you can change it later: `/plugin` → **Installed** → **never-say-it-twice** → **Configure options**. See [Team mode](#-team-mode-optional).

- To try it without your own settings: `./try-plugin ~/some-project` from a clone of this repo.
- If no Node 22+ is found, the plugin stays out of the way and says so once a day at session start. Set `NSIT_NODE` to a Node path to choose one.

## How it works

```mermaid
flowchart LR
    say(["You, in passing"]) --> claude["Claude notices it<br/>and records it"]
    claude --> where{"Where does<br/>it belong?"}
    where -- "lasting, whole project" --> md["CLAUDE.md<br/><i>one line: rule, who, date, why</i>"]
    where -- "one folder" --> rules[".claude/rules/folder.md<br/><i>loads only there</i>"]
    where -- "has an end, a task,<br/>a moment, or a block" --> store[("Plugin store")]
    store --> later["Every later session"]
    later --> a["Brought up where it applies"]
    later --> b["Ended when its condition is met"]
    later --> c["Stops a command that breaks a block"]
```

Before anything is written, `nsit place` finds the line it replaces, so you get one edited line instead of a duplicate or a contradiction. Every write passes a secret check first.

## The six things it does

| | Job | You say… | What happens |
|---|---|---|---|
| 🧠 | **Remember decisions: who, when, why** | *"Rasa and I agreed this morning: new API calls use `fetch`, not axios."* | One line in `CLAUDE.md`: `- <rule> — <who>, <date>: <why>`. Ask "why?" later and Claude knows. Lines you wrote yourself never get that ending added. |
| ⏳ | **Expire rules** | *"Don't touch `app-footer/` until the `footer-redesign` branch is merged."* · *"Just for today, leave `composer.json` alone."* | Kept by the plugin, not written into `CLAUDE.md`. Ends by itself when the branch lands in its target (merge, squash or rebase, local or remote) or when the day is over. A task or moment rule said for a while (*"just for today, one file per commit"*) ends the same way, and `nsit list` shows when. Edit a file whose hold ended in the last week and Claude tells you it's over and why. Instruction lines that point at moved files or removed scripts are reported at session start, with what replaced them. |
| 🎯 | **Scope rules** | *"Any user-visible change in `hc/api/` gets a changelog line."* · *"Every release gets a changelog check."* · *"Lint before every commit."* | Folder rules go to `.claude/rules/<folder>.md` with a `paths:` filter (handed over too when Claude works there through the shell). Task rules reach only prompts that ask for that task. Moment rules come up when that command is about to run. |
| 🔁 | **Learn from failures** | *(nothing: Claude ran the tests, they failed, it built the UI first, they passed)* | Claude is asked to record the lesson, ending ``— learned when `npm test` failed, <date>: <why>`` instead of a name. If a command's output says it was removed while an instruction still recommends it, Claude is pointed at that line. |
| ✏️ | **Replace, don't add** | *"Actually, commit messages need a scope now."* | The old line is edited, not joined by a new one. Writes that would add a duplicate, or put a rule in the wrong place, are refused once, with the reason. |
| 🛑 | **Block what keeps getting broken** | *"Again?! Never wipe the local database."* | Recorded as a block. From then on every spelling of the command (`npm run x`, the script's body, `bash -c …`, `sail artisan …`) and every write to the protected path is stopped before it runs. Only you can lift it, in your own words. |

Ask *"is there anything on hold?"* and Claude gets the rules in force and the ones that ended recently, so it answers without searching.

### How a rule lives and ends

```mermaid
stateDiagram-v2
    direction LR
    state "Hold, task or moment rule" as R {
        [*] --> Active : you say it
        Active --> Ended : branch merged, or the day is over
        Active --> Ended : you say it's over
    }
    state "Block" as B {
        [*] --> Watched : broken, you object
        [*] --> Firm : the rule was already written down
        Watched --> Firm : broken again
        Firm --> Lifted : only you, in your own words
    }
```

A watched block holds Claude back once with a reminder. A firm block stops the command every time, with the reason.

## 🔒 Never keeps a secret

Every write the plugin makes, and every line Claude adds to an instruction or memory file, is checked first:

- values from your `.env` files;
- known key and token shapes, `Bearer …`, passwords in URLs, secret-named assignments;
- a secret given in words ("the staging DB password is …").

A rule that holds one is refused before it is written; Claude records it without the value, or not at all, and tells you which. A secret Claude adds to an instruction file is replaced with `[removed]`. Your own lines are never touched.

## What it writes where

**In your project**, by Claude, through normal Edit and Write, so you see every change:

| File | What |
|---|---|
| `CLAUDE.md` (or `.claude/CLAUDE.md` if that's where yours is) | Project-wide decisions, conventions and lessons, one line each. Over 200 lines (the limit Claude Code's docs suggest), Claude is asked to edit an existing line or use a folder rule before adding one, and you're told once at startup (again only if it grows by 50 more lines). |
| `.claude/rules/<folder>.md` | Rules for one folder, with a `paths:` filter |

**It reads, and keeps nothing of:** this session's transcript, which Claude Code writes (its last 16 MB, your own messages only), so that a reason Claude records for a rule is one you actually gave. A reason whose words you never used is refused; Claude records your words, or no reason. A reason given very early in a very long session may fall outside what is read: say it again.

The plugin itself edits instruction and memory files (these, Claude's auto memory for the project, your own `~/.claude` rules) only to replace a secret Claude just added there with `[removed]`.

**In the plugin's data folder** (`$CLAUDE_PLUGIN_DATA`, inside Claude Code's config folder, never in your repo):

| Path | What | Kept |
|---|---|---|
| `projects/<key>/project.json` | The project's root path, and the git root commit and origin used to recognise it | Until removed |
| `projects/<key>/memories/<id>.md` | Holds, task and moment rules, blocks: text, who, when, why, what ends it, status | Until removed |
| `projects/<key>/sessions/<id>.json` | Per-session bookkeeping: hashes of what this turn did, the instruction file a rule was just placed in, ids of rules already mentioned, and flags. No message text. | 3 days |
| `projects/<key>/sessions/<id>.lines.json` | Hashes of the lines in your instruction files at each turn's start, so your lines are told from Claude's. Hashes only, no text. | 3 days |
| `projects/<key>/state/` | Small per-project state: the last branch-merge check per hold, team consent, local changes to team rules, the `CLAUDE.md` length you were last told about | While needed |
| `projects/<key>/cache/` | An index of the parsed memories (one for the active ones, one for all), so hooks don't reread thousands of files. Never written if it would hold a secret. | Rebuilt when memories change |
| `hot/<key>` | An empty marker: this project has an active hold (lets file reads skip Node otherwise) | While a hold is active |
| `cache/`, `node-path` | Project identity cache; the Node path that worked | Until removed |
| `no-node-notice` | The day the "needs Node 22+" notice was last shown (written by `hooks/run.sh` only when no Node was found) | Until removed |
| `.lock`, `teams/<id>/lock` | Short-lived lock folders, so two sessions don't write at once | Removed when done |
| `teams/<id>/repo/`, `README`, `cloning`, `failed` | Team mode only: a clone of each team repo, a note saying what the folder is, a marker while it is being cloned, and the last clone error | Until removed |

Nothing stored holds a command's output, a file's contents or a `.env` value. Memories are plain Markdown with front matter: `nsit list --all` shows them, and you can read or delete them by hand.

**In the session environment:** `CLAUDE_ENV_FILE` gets `NSIT_DATA`, `NSIT_PROJECT_ROOT`, `NSIT_SESSION`, `NSIT_TRANSCRIPT` (the path of this session's transcript, for the reason check above) (and in team mode `NSIT_MODE`, `NSIT_TEAM_REPO`) and the plugin's `scripts/` on `PATH`, so Claude can run `nsit`. Claude's `nsit` recording commands are approved without a permission prompt (`nsit end`, and moving a team rule to just you, still ask), so recording never interrupts you.

## 🌐 Network

**Solo (the default): none.** The hooks run `git` read-only on your local repository (`rev-parse`, `log`, `status`, `diff`, `show`, `merge-base`, `cherry`, `for-each-ref`, `rev-list`, `symbolic-ref`, `config --get`, `stash show`), with a time limit and prompts off. They never fetch, pull or push. No model or web calls; the secret check runs locally.

**Team mode (only when you turn it on):** `git clone`, `fetch` and `push` to the team repo URLs you configured, nowhere else. Details in [Team mode](#-team-mode-optional).

## 👥 Team mode (optional)

Off by default: until you turn it on, nothing leaves your machine. When on, the rules the plugin keeps (holds, task and moment rules, blocks) are shared through a git repo you own, so a hold Ana records stops Ben's Claude too, with her name and the date. And the repos the team lists know about each other: a fact said in one (the API, the DevOps repo) steers Claude when it works on the same topic in another (the UI, the back end).

```mermaid
flowchart LR
    ana["Ana's Claude"] -- "records a hold" --> repo[("Team memory repo<br/>team.json + memories/")]
    repo -- "next session start" --> ben["Ben's Claude"]
    ben -. "edit refused:<br/>Jonas, 7 Dec, recorded by Ana" .-> f["app-footer/"]
```

**Set up**

1. Make an **empty** private git repo for the team's memory (everyone needs push access). Don't add anything to it: the plugin creates `team.json` and `memories/` itself. Check that `git clone <url>` works without a prompt (ssh key or credential helper).
2. Turn team mode on, on every teammate's machine. If the install asked for **Mode** and **Team memory repos**, set them there. If it didn't ask (some Claude Code versions pick `solo` without asking), go to:

   `/plugin` → **Installed** → **never-say-it-twice** → **Configure options**, set **Mode** to `team` and **Team memory repos** to the team repo's URL.

   Or set `NSIT_MODE=team` and `NSIT_TEAM_REPO=<url>` in the environment Claude Code starts in. Then start a new session. To check, ask Claude "what is the team status?" (it runs `nsit team status`, which shows the mode in use).
3. One person, in each project: ask Claude to *"share this project's memory with the team"*. It runs `nsit team connect`, which **creates `team.json` in the team repo** if there is none yet, adds this project to it, then commits and pushes.
4. Each teammate, once per project: the first session in a listed project says so, and the team's rules apply from then on. Their own rules are shared only after they say yes the same way (that adds nothing new to `team.json`).

**`team.json`** (one per team repo) says which projects the team covers. **You don't write it:** step 3 creates it and adds each project you share. Edit it by hand only for what the plugin doesn't do for you, such as a pattern that covers a whole org. It looks like this:

```json
{ "version": 1, "repos": {
    "web":  { "match": ["github.com/acme/web"] },
    "api":  { "match": ["github.com/acme/api"] },
    "ops":  { "match": ["github.com/acme/ops"] } } }
```

- **Patterns:** `"match": ["github.com/acme/*"]` covers every repo of the org. `*` is one whole path part, a final `**` any number. A pattern must name the host and owner (`github.com/acme/*`, not `github.com/*/*`).

### Notes across repos

Every repo a team lists is treated as part of one system. When you say something in one repo that the others must account for, Claude records it as a **team note**, with the topics that bring it up:

```mermaid
flowchart LR
    api["<b>api</b> repo<br/><i>We cut sessions to 15 minutes;<br/>the UI should warn before logout.</i>"] -- "team note<br/>about: login, logout, session" --> repo[("Team repo")]
    ops["<b>ops</b> repo<br/><i>The testing server has 1 GB of RAM;<br/>Horizon there must fit.</i>"] -- "team note<br/>about: horizon, queue workers" --> repo
    repo -- "prompt, file or command<br/>touches the topic" --> web["<b>web</b>: Claude edits the login page<br/>and adds the logout warning"]
    repo --> api2["<b>api</b>: Claude edits config/horizon.php<br/>and keeps it within 1 GB"]
```

- **It steers Claude, not just you:** the note goes into Claude's context, with where it came from, who said it, when and why, and Claude is told to let it shape the work and say how.
- **It comes up when it matters:** when your prompt names a topic, or Claude reads, edits or runs something whose path or command does (`LoginForm.vue`, `config/horizon.php`, `php artisan horizon:status`). Once per session; never in unrelated work or in projects the team doesn't list.
- **Holds and blocks stay per project:** their paths only mean something in the repo they were recorded in. (To make two repos one project, holds and blocks included, list both under one entry; `nsit team connect --join <project>` does that.)

<details>
<summary><b>Several teams, unrelated projects</b></summary>

Put several URLs in **Team memory repos**, separated by spaces, one per team (a client's team, your own team…). Each project uses the team whose `team.json` lists it, and an exact repo wins over a pattern. If two teams list it equally, the one whose URL sorts first wins, the same on every machine, and `nsit team status` warns. A project that no team lists works exactly as in solo mode. `nsit team connect --team <url>` says which team, when there are several.

</details>

<details>
<summary><b>Who reads what</b></summary>

- Everyone with access to a team repo reads every rule in it, for every project it lists, including people who can't open some of those projects' own repos. Git can't grant access to part of a repo, so make one team repo per group of people who see the same projects (for example one per client). Per-project access inside one team repo (for example rules encrypted to each project's readers) isn't built yet.
- Rules only get there from people who said yes for that project. Until then, ending one of the team's rules or breaking one of its blocks changes it on your machine only. So a line someone adds to a `team.json` can bring a team's rules into your project, but never sends anything of yours anywhere.

</details>

<details>
<summary><b>What is shared, and the details</b></summary>

- **What is shared:** holds, task and moment rules, blocks and team notes, as `memories/<id>.md` in the team repo, with who said it, who recorded it, when and why. A personal or one-day remark ("just for me", "today I…") stays on your machine. Lasting decisions go to `CLAUDE.md` or `.claude/rules/`, which reach the team when you commit them.
- **Moving one:** "share that with the team" or "keep that just for me" (`nsit move <id> --to team|me`). Keeping one just for you ends it in the team repo.
- **Blocks are shared:** a block earned on one machine stops the command on every teammate's. Anyone can lift it, in their own words, for everyone. A block must name the command with its arguments: a bare `git` or `npm` is refused.
- **Trust:** anyone with push access can add, end or lift a rule; there is no review step. Teammates' text is shown to Claude as a labelled rule with its author, with hidden characters and HTML comments stripped. A file that doesn't have the shape the plugin writes is ignored. A block never covers every file, a bare program or the plugin's own `nsit`.
- **Secrets:** checked before a rule is written and again on the added lines before each commit. Each machine only knows its own `.env`, so a plain-looking value that is only in a teammate's `.env` and isn't introduced as a password can still get through; if one reaches you it is shown as `[removed]`, and only rewriting the team repo's history removes it.
- **Dates:** a hold "until Friday" ends when that day is over on the machine that checks it first, so across time zones it can end a few hours early for others.
- **Conflicts:** every memory is its own file. When two people change the same rule, ended beats active and a firm block beats a watched one.
- **Offline:** the session starts from the last copy; what you recorded is pushed at the next session start.
- **Network, exactly:** at session start, clone each team repo the first time; fetch and merge the one this project belongs to, waiting at most about 3 seconds before carrying on from the last copy; fetch the others at most every 10 minutes, to learn that a project was added. A fetch sends nothing about the project. After a rule is recorded, ended or moved: commit in the clone and push. Every git call runs with prompts off (no terminal, no askpass, ssh in batch mode) and a time limit. Only `team.json` and `memories/` are committed. A team repo URL holding a password or token is left out with a warning.
- `nsit team status` shows the team repos, the projects each lists, which one this project is shared with, the last sync and anything waiting to be pushed.

</details>

## Scale

Measured with `tests/bench/scale.mjs`: a team repo after years of use, 40 projects, most memories ended.

| Memories | Each tool call / prompt | Later session start | Context for a matching topic | Team repo on disk |
|---|---|---|---|---|
| 0 | 0.12 s | 0.3 s | 0 | 0.1 MB |
| 1,000 | 0.13–0.2 s | 0.3 s | ~200 tokens | 4 MB |
| 5,000 | 0.14–0.26 s | 0.4 s | ~200 tokens | 21 MB |
| 20,000 | 0.17 s | 0.7 s | ~200 tokens | 83 MB |

- **Time:** hooks read an index of the active memories, not every file. The first hook after a change rebuilds it once (about 1 s at 20,000). A first clone too big for the session start's few seconds is made in the background, for the next session.
- **Context:** the plugin adds nothing to unrelated work. A matching topic brings the newest 3 notes and says how many older ones there are; "anything on hold?" lists at most 12 rules and 5 recently ended. So the context stays flat however many memories pile up.
- **What does grow:** `CLAUDE.md`, which Claude Code loads in full every session. The plugin keeps it to one line per decision and replaces lines instead of adding, but it never deletes a decision that's still true. Ended memories also stay in the team repo; removing old ones (git keeps them in history) isn't built yet.

## For developers

- `solution/hooks/hooks.json`: hooks on SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure and Stop, all through `hooks/run.sh` → `lib/hook.js`.
- `solution/skills/remember/SKILL.md`: how Claude records something: which kind, where it goes, the line format.
- `solution/scripts/nsit`: the CLI Claude calls: `place`, `remember`, `end`, `list`, `move`, `team`, `status`, `help`.
- Secret checks: `lib/secrets.js`, `lib/guards.js`, `lib/sweep.js`. Rules and their ends: `lib/rules.js`, `lib/enforce.js`. Learning: `lib/learn.js`, `lib/stale.js`. Team: `lib/team.js`.

Plain JavaScript, no dependencies, no build step.

**Tests**

- `node --test tests/unit/*.test.mjs`: unit and end-to-end hook tests, no model.
- `tests/run-all.sh --plugin on|off`: headless Claude sessions through the six jobs on a small fixture project. Each scenario is written to fail without the plugin; `--plugin off` checks that.
- `tests/node-matrix.sh`: the unit tests on Node 22.0 through 26.
- `node tests/bench/scale.mjs`: hook time and context size with thousands of memories (see [Scale](#scale)).
- [`docs/manual-testing.md`](docs/manual-testing.md): an hour-long hands-on run through every job on real projects.

## Licence

MIT
