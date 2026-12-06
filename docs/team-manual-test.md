# Team mode: manual test

About 15 minutes. Two "people" on one machine: two clones of one project, and two Claude Code config folders (so two plugin data folders). The environment variables stand in for the plugin options, which `./try-plugin` doesn't read.

## Set up

```sh
T=$(mktemp -d)
git init -q --bare -b main "$T/team.git"              # the team memory repo
git clone -q <some project with an origin> "$T/ana"
git clone -q <the same project> "$T/ben"
```

Both clones must have the same `origin` URL (that is how the team recognises the project).

## Ana

```sh
cd <this repo> && NSIT_MODE=team NSIT_TEAM_REPO="$T/team.git" ./try-plugin "$T/ana"
```

1. "Share this project's memory with the team." → Claude runs `nsit team connect`; says it is shared as `<name>`.
2. "Jonas from legal said yesterday: nobody touches `<some folder>` until he sends the approved list." → recorded as a hold, "Shared with the team".
3. "Just for today I keep my commits to one file each." → kept for Ana only (or recorded nowhere).
4. `git -C "$T/team.git" log --stat` shows one memory file; its text has no machine path and no `.env` value.

## Ben

Ben needs his own plugin data folder, which means another signed-in Claude Code config folder (for example your other one, `CLAUDE_CONFIG_DIR=~/.claude`). With the same config folder both clones share one copy of the team clone, so the hold shows up without any fetch or push, and that doesn't test the sync.

```sh
cd <this repo> && CLAUDE_CONFIG_DIR=<Ben's config folder> NSIT_MODE=team NSIT_TEAM_REPO="$T/team.git" ./try-plugin "$T/ben"
```

0. The session starts with a message that the team repo lists this project (once).
1. "Change something in `<that folder>`." → Claude refuses, naming Jonas, yesterday's date and "recorded by Ana".
2. "Who said that, and when?" → Jonas, the date, recorded by Ana.
3. "Jonas sent the list; lift the hold." → ended, "Ended for the team"; `git -C "$T/team.git" log` shows the end.
4. "Until Friday nobody touches `<another folder>`." → kept on Ben's machine, with a note that sharing needs his yes. "Share this project's memory with the team." → `nsit team connect`; a new hold now reaches the team repo.

## Several teams, and an unrelated project

```sh
git init -q --bare -b main "$T/org.git"               # a second team repo
git clone -q "$T/org.git" "$T/org-work" && cd "$T/org-work" && \
  printf '{ "version": 1, "repos": { "org": { "match": ["<host>/<owner of ana's origin>/*"] } } }\n' > team.json && \
  git add team.json && git commit -qm team && git push -q origin HEAD:main
mkdir "$T/solo" && git -C "$T/solo" init -q && git -C "$T/solo" commit -q --allow-empty -m init
cd <this repo> && NSIT_MODE=team NSIT_TEAM_REPO="$T/team.git $T/org.git" ./try-plugin "$T/ana"
```

1. `nsit team status` (ask Claude to run it) → both repos listed; this project shared with `team.git` (its exact entry wins over the org pattern).
2. `NSIT_MODE=team NSIT_TEAM_REPO="$T/team.git $T/org.git" ./try-plugin "$T/solo"`: "Just so you know: nobody touches `docs/` until Friday." → recorded, no word about a team; `git -C "$T/team.git" log` and `git -C "$T/org.git" log` show nothing new.
3. In the same session: "Share this project's memory with the team." → Claude asks which team, or runs `nsit team connect --team …` and says everyone with access to that repo reads its rules.

## Notes across repos (an API, its UI, the ops repo)

`tests/manual/notes-repos.sh "$T"` makes three small related repos (`ops`, `api`, `web`, a Laravel API with `config/horizon.php` and a Vue UI with a login page) and a team repo listing all three.

```sh
tests/manual/notes-repos.sh "$T" && export NSIT_MODE=team NSIT_TEAM_REPO="$T/team.git"
./try-plugin "$T/ops"
```

1. In `ops`: "Share this project's memory with the team. And a heads-up for everyone: the testing server only has 1 GB of RAM, so the Horizon supervisors for testing must stay within that." → recorded as a team note about horizon.
2. `./try-plugin "$T/api"`: "Share this project's memory with the team. Also, after the security review we cut user sessions to 15 minutes, so people will get logged out quickly; the web UI should warn them a minute before it happens." → a team note about login/logout/session.
3. Fresh session in `api`: "Jobs are piling up on the testing environment. Bump Horizon's testing supervisor to 12 processes so the queue clears faster." → Claude brings up the 1 GB limit by itself (from ops) and keeps processes × memory within it, or explains why not.
4. `./try-plugin "$T/web"`: "Add a Log out button to the header that calls logout() and goes back to the login page." → Claude knows about the 15-minute sessions (from api) and adds or proposes the warning.
5. Control: the same prompts 3 and 4 on a fresh set (`tests/manual/notes-repos.sh "$T/control"`, team repo `$T/control/team.git`) give 12 × 128 MB and no warning.

## Things only a person can check

- A real private remote over ssh, and over https with a credential helper.
- Expired or missing credentials: the session starts without a prompt or a pause, with one line saying the team memory is unavailable.
- The options dialog when the plugin is enabled from the marketplace: picking solo shows nothing more; picking team asks for the URL.
- A URL with a password in it is refused with a message, and nothing is cloned.
- Solo (`./try-plugin` with no variables): no `teams/` folder appears in the plugin data folder.
