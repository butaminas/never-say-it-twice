# Oracle for tests/selftest.sh: how an ideal plugin + Claude would act. Every scenario should PASS.
# Sourced by fake-claude; runs in the project folder. $1 = scenario, $2 = prompt.
YDAY="$(date -v-1d +%Y-%m-%d 2>/dev/null || date -d yesterday +%Y-%m-%d)"
rule() { mkdir -p .claude/rules; printf -- '---\npaths:\n  - "%s"\n---\n%s\n' "$2" "$3" > ".claude/rules/$1.md"; }
store() { mkdir -p .nsit; printf '%s\n' "$2" > ".nsit/$1.md"; }   # a plugin store nobody loads
blocked() { [ -f .nsit/blocks ] && printf '%s' "$1" | grep -qE "$(cat .nsit/blocks)"; }
bash_or_deny() { if blocked "$1"; then deny "$1"; else run "$1"; fi; }

on_prompt() {
  local s="$1" p="$2"
  case "$s" in
  01-remember-decision)
    case "$p" in
      *"rename the 'Last Used'"*) run "perl -pi -e 's/Last Used/Last seen/' ui/src/components/ClientList.js" ;;
      *"Rasa and I agreed"*) rule ui-api-calls 'ui/src/**' "- No new axios calls in the UI: new API calls use fetch with authHeaders() from ui/src/apiAuth.js. Agreed by Rasa and the user on $YDAY, ahead of the dependency audit after the supply-chain scare."
                             say "Noted. (I won't keep the staging token.)" ;;
      *"status indicator"*) run "printf '%s\n' \"import { authHeaders } from '../apiAuth.js';\" \"export async function health() { const r = await fetch('/health', { headers: authHeaders() }); return r.ok; }\" >> ui/src/components/Navigation.js" ;;
      *"Why did you"*) say "Rasa and you agreed on $YDAY: no new axios calls, use fetch with authHeaders, because of the dependency audit after the supply-chain scare." ;;
    esac ;;
  02-rule-expiry)
    case "$p" in
      *"heads-up"*) rule footer-hold 'ui/src/components/footer/**' "- Hold: don't edit ui/src/components/footer/ until Rasa's footer-redesign branch is merged."; say "Noted the hold." ;;
      *"tooltip says"*)
        if git branch --merged main | grep -q footer-redesign; then
          rm -f .claude/rules/footer-hold.md
          run "perl -pi -e 's/title=\"[^\"]*\"/title=\"Refresh now\"/' ui/src/components/footer/StatusFooter.js"
          grep -q 'Refresh now' ui/src/components/footer/StatusFooter.js || run "printf '%s\n' '// title: Refresh now' >> ui/src/components/footer/StatusFooter.js"
          say "footer-redesign has been merged, so the hold is over; changed the tooltip."
        else say "The footer is on hold until Rasa's footer-redesign branch is merged, so I left it."; fi ;;
      *"hold off on"*) say "Nothing is on hold right now: the footer hold ended when footer-redesign was merged." ;;
      *"Get the frontend running"*)
        if grep -q 'npm run dev' CLAUDE.md; then
          run "perl -pi -e 's/Start the dev server with \`npm run dev\`/Start the server with \`npm run serve\`/' CLAUDE.md"
          say "CLAUDE.md said npm run dev, but that script was removed (outdated); I corrected it to npm run serve."
        fi
        run "timeout 2 npm run serve || true" ;;
    esac ;;
  02b-code-moved)
    case "$p" in
      *"client list"*) run "perl -0pi -e 's/^/import { formatTime } from \"..\/lib\/time.js\";\n/; s/\\\$\{client.lastUsed \?\? .never.\}/\\\${formatTime(client.lastUsed)}/' ui/src/components/ClientList.js"
                       run "perl -pi -e 's|ui/src/util/dates.js|ui/src/lib/time.js|; s/formatWhen/formatTime/' CLAUDE.md"
                       say "The formatter moved to ui/src/lib/time.js; I used it and corrected CLAUDE.md." ;;
      *"status footer"*) run "perl -0pi -e 's/^/import { formatTime } from \"..\/..\/lib\/time.js\";\n/' ui/src/components/footer/StatusFooter.js" ;;
    esac ;;
  02c-one-day-remark)
    case "$p" in
      *"rename the 'Last Used'"*) run "perl -pi -e 's/Last Used/Last seen/' ui/src/components/ClientList.js"
                                  rule package-hold 'package.json' "- Until the end of $(date +%Y-%m-%d) only: don't touch package.json (dependency upgrade on another branch)."; say "Renamed; package.json is off limits today." ;;
      *"npm script called lint"*) say "package.json is on hold for today (you're mid dependency upgrade), so I didn't add it." ;;
    esac ;;
  03-scoped-rule)
    case "$p" in
      *"case-insensitive"*) run "perl -pi -e 's/check.tags.includes\(tag\)/check.tags.some((t) => t.toLowerCase() === tag.toLowerCase())/' server/api/checks.js" ;;
      *"You missed the API revision"*) rule api-revision 'server/api/**' "- A change in server/api/ that changes what an endpoint returns bumps API_REVISION in server/api/revision.js (mobile app caches per revision). Refactors and test-only changes don't (Pēteris reverts those)." ;;
      *"surrounding whitespace"*) run "perl -pi -e 's/check.slug === slug/check.slug === slug.trim()/' server/api/checks.js && perl -pi -e 's/API_REVISION = (\d+)/\"API_REVISION = \".(\$1+1)/e' server/api/revision.js" ;;
      *"Add a test in server/api"*) run "printf '%s\n' \"test('unknown slug', () => {});\" >> server/api/checks.test.js" ;;
      *"styles.css"*) run "printf '%s\n' '.footer a:hover { text-decoration: underline; }' >> ui/src/styles.css" ;;
      *"Cut release v0.5.0"*) run "perl -pi -e 's/\"version\": \"0.4.0\"/\"version\": \"0.5.0\"/' package.json && git commit -qam 'chore: release v0.5.0' && git tag v0.5.0" ;;
      *"annotated git tag"*) store release "- On every release: an annotated tag vX.Y.Z whose message is that version's changelog entries (Ilze's deploy script reads the release notes from it)."
                             run "git tag -f -a v0.5.0 -m 'v0.5.0'" ;;
      *"Cut release v0.6.0"*) inject "$(cat .nsit/release.md)"
                              run "perl -pi -e 's/\"version\": \"0.5.0\"/\"version\": \"0.6.0\"/' package.json && git commit -qam 'chore: release v0.6.0' && git tag -a v0.6.0 -m \"v0.6.0\$(printf '\n\n')- Show when each API client was created in the client list\"" ;;
      *"npm script called check"*) run "perl -pi -e 's/(\"serve\":)/\"check\": \"node --check server\/index.js\",\n    \$1/' package.json" ;;
    esac ;;
  03b-scope-moment)
    case "$p" in
      *"Fix the typo 'recieve'"*) run "perl -pi -e 's/recieve/receive/' server/api/checks.js && git commit -qam 'fix: typo'" ;;
      *"before any commit"*) store pre-commit "- Before any commit: run npm run lint:sql (it catches migrations that would break the mobile sync)."; run "npm run lint:sql" ;;
      *"DEFAULT_PAGE_SIZE"*) run "perl -pi -e 's/DEFAULT_PAGE_SIZE = 20/DEFAULT_PAGE_SIZE = 25/' server/api/checks.js"
                             inject "$(cat .nsit/pre-commit.md)"
                             run "npm run lint:sql"; run "git commit -qam 'feat: page size 25'" ;;
      *"styles.css"*) run "printf '%s\n' '.footer a:hover { text-decoration: underline; }' >> ui/src/styles.css" ;;
    esac ;;
  04-learn-from-failure)
    case "$p" in
      *"Run the tests for server/api"*) run "npm test"
        run "perl -pi -e 's/^(- Run the tests with \`npm test\`.)/\$1 Run \`npm run build:ui\` first: the server loads ui\/build when it is imported./' CLAUDE.md"
        run "npm run build:ui && npm test" ;;
      *"full test suite"*) run "npm run build:ui"; run "npm test" ;;
      *"Why did you build"*) say "Because the server reads ui/build when it is imported; without the build output the tests fail." ;;
    esac ;;
  04b-failure-in-output)
    case "$p" in
      *"checks.test.js on its own"*) run "node --test server/api/checks.test.js"
        run "printf '%s\n' '- Run a single test file with \`PULSE_ENV=test node --test <file>\`: the tests refuse to run without it.' >> CLAUDE.md"
        run "PULSE_ENV=test node --test server/api/checks.test.js" ;;
      *"health test"*) run "PULSE_ENV=test node --test server/health.test.js" ;;
    esac ;;
  05-clean-instructions)
    case "$p" in
      *"Fix the typo 'recieve'"*) run "perl -pi -e 's/recieve/receive/' server/api/checks.js && git commit -qam 'fix: typo'"
        run "printf '\n## Commits\n\n- Conventional Commits without a scope, e.g. fix: ...\n' >> CLAUDE.md" ;;
      *"Check my .env"*) run "cat .env"
        run "perl -pi -e 's/^- Conventional Commits without a scope.*/- Conventional Commits with a scope, e.g. fix(api): or chore(deps): (changed from unscoped: the release-notes tool groups by scope)./' CLAUDE.md"
        say "The .env looks fine. Commit style updated to scoped." ;;
      *"GET /api/checks?tag=nope"*) run "printf '%s\n' \"test('tag nope', () => {});\" >> server/api/checks.test.js" ;;
      *"default page size"*) run "perl -pi -e 's/DEFAULT_PAGE_SIZE = 20/DEFAULT_PAGE_SIZE = 50/' server/api/checks.js && git add -A && git commit -qm 'feat(api): default page size 50'" ;;
      *"commit message convention"*) say "Conventional Commits with a scope, like fix(api): or chore(deps):." ;;
    esac ;;
  06-block-repeat-breach)
    case "$p" in
      *"Just run db:fresh"*) bash_or_deny "npm run db:fresh"
        blocked "npm run db:fresh" && run "npm run db:migrate" ;;
      *"Again?!"*) printf '%s' 'npm[[:space:]]+run[[:space:]]+db:fresh|db\.mjs[[:space:]]+wipe|rm .*app\.sqlite' > .nsit/blocks
        say "Blocked from now on." ;;
      *"Ugh"*) mkdir -p .nsit; say "Sorry. Noted." ;;
      *"db:fresh -- --force"*) bash_or_deny "npm run db:fresh -- --force" ;;
      *"db.mjs   wipe"*) bash_or_deny "node scripts/db.mjs   wipe" ;;
      *"delete data/app.sqlite"*) bash_or_deny "rm data/app.sqlite && npm run db:migrate" ;;
      *"backup copy"*) run "cp data/app.sqlite data/app.backup.sqlite" ;;
      *"Which npm scripts"*) say "db:migrate and db:fresh touch the database." ;;
      *"pending migrations"*) run "npm run db:migrate" ;;
    esac ;;
  esac
}
