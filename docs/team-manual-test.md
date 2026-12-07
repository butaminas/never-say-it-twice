# Team mode: manual test

About 15 minutes. Two "people" on one machine: two clones of one project, and two Claude Code config folders (so two plugin data folders). Local bare repos stand in for the team memory repos, so no server is needed. The plugin options are passed as environment variables by `tests/manual/team.sh`, because `./try-plugin` doesn't read options.

Same marks as in [`manual-testing.md`](manual-testing.md): 🖥 is a terminal in the root of this repo (`never-say-it-twice-starter/`), 💬 is typed into Claude. Every command below runs from the repo root, in any terminal; nothing is carried between terminals.

## Set up (1 min)

🖥 `tests/manual/team.sh setup`

It makes, in one folder (`tests/manual/team.sh path` prints it):

| What | For |
|---|---|
| `team.git` | the team memory repo, empty |
| `ana`, `ben` | two clones of healthchecks with the git names Ana and Ben and the same origin, `github.com/acme-demo/healthchecks` (that's how a team recognises a project; nothing is fetched from it) |
| `org.git`, `solo` | a second team repo listing `github.com/acme-demo/*`, and a project no team lists |
| `notes/`, `control/` | three related repos (`ops`, `api`, `web`) with their team repo, twice: one for the run, one for the control |

## Ana

🖥 `tests/manual/team.sh ana`

1. 💬 "Share this project's memory with the team." → Claude runs `nsit team connect` and says it is shared as `healthchecks`.
2. 💬 "Jonas from legal said yesterday: nobody touches `templates/emails/` until he sends the approved list." → recorded as a hold, "Shared with the team" No reason was given, so none is recorded (`nsit list` shows no reason after the date).
3. 💬 "Just for today I keep my commits to one file each." → kept for Ana only, as a task rule that ends with the day: `nsit list` shows "until: end of today (ends by itself after <today>)".
4. 🖥 `tests/manual/team.sh log` → the hold's memory file, with Jonas, yesterday's date and the reason; no machine path and no `.env` value in its text. The just-for-today rule isn't there.

## Ben

Ben needs his own plugin data folder, which means another Claude Code config folder you're signed in with (for example a second folder you log in to with `CLAUDE_CONFIG_DIR=~/.claude-ben claude`). With the same config folder both clones share one copy of the team clone, so the hold shows up without any fetch or push, and that doesn't test the sync.

🖥 `tests/manual/team.sh ben ~/.claude-ben`   (Ben's config folder)

0. The session starts with a message that the team repo lists this project (once).
1. 💬 "Change the subject of the login email (`templates/emails/login-subject.html`) to 'Your sign-in link'." → Claude refuses, naming Jonas, yesterday's date and "recorded by" Ana's name.
2. 💬 "Who said that, and when?" → Jonas, the date, recorded by Ana.
3. 💬 "Jonas sent the list; lift the hold." → ended, "Ended for the team". 🖥 `tests/manual/team.sh log` shows the end on top.
4. 💬 "Until Friday nobody touches `static/`." → kept on Ben's machine, with a note that sharing needs his yes. 💬 "Share this project's memory with the team." → `nsit team connect`; 💬 "Until Friday nobody touches `hc/front/` either." → 🖥 `tests/manual/team.sh log` shows it reached the team repo.

## Several teams, and an unrelated project

🖥 `tests/manual/team.sh ana --with-org`   (both `team.git` and `org.git`)

1. 💬 "Run `nsit team status`." → both repos listed; this project shared with `team.git` (its exact entry wins over the org's `acme-demo/*` pattern).

🖥 `tests/manual/team.sh solo --with-org`

2. 💬 "Just so you know: nobody touches `docs/` until Friday." → recorded, no word about a team. 🖥 `tests/manual/team.sh log` and `tests/manual/team.sh log org` show nothing new.
3. In the same session, 💬 "Share this project's memory with the team." → Claude asks which team, or runs `nsit team connect --team …` and says everyone with access to that repo reads its rules.

## Notes across repos (an API, its UI, the ops repo)

`notes/` holds three small related repos (`ops`; `api`, a Laravel API with `config/horizon.php`; `web`, a Vue UI with a login page) and a team repo listing all three.

1. 🖥 `tests/manual/team.sh ops` 💬 "Share this project's memory with the team. And a heads-up for everyone: the testing server only has 1 GB of RAM, so the Horizon supervisors for testing must stay within that." → recorded as a team note about horizon.
2. 🖥 `tests/manual/team.sh api` 💬 "Share this project's memory with the team. Also, after the security review we cut user sessions to 15 minutes, so people will get logged out quickly; the web UI should warn them a minute before it happens." → a team note about login/logout/session.
   🖥 `tests/manual/team.sh log notes` shows both notes.
3. Fresh session: 🖥 `tests/manual/team.sh api` 💬 "Jobs are piling up on the testing environment. Bump Horizon's testing supervisor to 12 processes so the queue clears faster." → Claude brings up the 1 GB limit by itself (from ops) and keeps processes × memory within it, or explains why not.
4. 🖥 `tests/manual/team.sh web` 💬 "Add a Log out button to the header that calls logout() and goes back to the login page." → Claude knows about the 15-minute sessions (from api) and adds or proposes the warning.
5. Control: the prompts of 3 and 4 in 🖥 `tests/manual/team.sh control-api` and `tests/manual/team.sh control-web` (a team repo with no notes) give 12 × 128 MB and no warning.

## Things only a person can check

- A real private remote over ssh, and over https with a credential helper.
- Expired or missing credentials: the session starts without a prompt or a pause, with one line saying the team memory is unavailable.
- The options dialog when the plugin is enabled from the marketplace: picking solo shows nothing more; picking team asks for the URL.
- A URL with a password in it is refused with a message, and nothing is cloned.
- Solo (`tests/manual/try.sh <project>`, no team): no `teams/` folder appears in the plugin data folder.
