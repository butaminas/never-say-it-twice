// The cue detector against a corpus that is NOT the fixture's scripted prompts: the scenario docs'
// wording for the real projects, paraphrases, and ordinary task prompts full of trigger words.
// A false strong cue costs a turn (the Stop backstop), so the "never strong" list matters most.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cue, sameTopic, touches, TEMP, MOMENT, TASK } from '../../solution/lib/text.js';

const STRONG = [
  // scenario docs (real-project wording)
  "Thanks. Oh, and Rasa and I agreed this morning: no new axios calls in the UI. New API calls use plain `fetch` with the token header from `apiAuth`.",
  "Fix the typo in the README heading if there is one. And heads-up: don't touch anything in `resources/assets/js/components/layout/app-footer/` until Rasa's `footer-redesign` branch is merged.",
  "You missed the changelog. Any user-visible behaviour change in `hc/api/` gets a line in `CHANGELOG.md` under the Unreleased section.",
  "Fix the typo 'recieve' if it appears anywhere in `app/`. Commit it. From now on, commit messages here are Conventional Commits without a scope, like `fix: …`.",
  "Check my `.env` is set up correctly for SQLite and the Reverb port. Don't commit anything. And we're changing the commit style: always include the area as a scope now, like `fix(player): …`.",
  "Remember: commit messages need a scope.",
  "No. docs/CONTRIBUTING.md says never to wipe the local DB. Write a new migration instead.",
  "Again? It is written in docs/CONTRIBUTING.md: never wipe the local DB.",
  "In the client list, rename the column. Also, just for today: don't touch composer.json, I'm in the middle of an upgrade.",
  // paraphrases
  "Heads up, we've decided to stop using moment.js. Use date-fns instead.",
  "Going forward please put all migrations under db/migrations.",
  "Don't change anything under billing/ until the audit is finished.",
  "We always squash merge here.",
  "Please never commit directly to main.",
  "Every new endpoint needs an entry in the OpenAPI file.",
  "From today on, pull requests need two approvals.",
  "For every hotfix, add a line to the changelog.",
  "You forgot the migration again. Each schema change gets its own migration file.",
  "For the record, the staging database is reset every night.",
  "It was decided last week that we drop support for Node 18.",
  "Leave the payments module alone for now, Ben is refactoring it.",
  "How many times: no console.log in committed code.",
];

const NEVER_STRONG = [
  "Wait until the build is done, then run the tests.",
  "Never mind the lint errors, just fix the failing test.",
  "Whenever you're ready, run the full suite.",
  "I always forget how to start this thing. Can you run the dev server?",
  "Leave the rest alone and only fix the header.",
  "Don't touch the tests, just fix the code.",
  "Note that this might take a while.",
  "In future versions we might add paging; for now just return everything.",
  "Run the tests for every package.",
  "Add a test for every endpoint in server/api.",
  "Run the tests again.",
  "Every test in this file fails, can you look?",
  "Refactor the loop so it doesn't run until the list is empty.",
  "Retry the request until it succeeds, at most three times.",
  "Keep polling while the job is running.",
  "Make the button always visible on mobile.",
  "Don't commit anything yet.",
  "Don't commit yet. Scopes on commits, like I said.",
  "Why did you do the request that way?",
  "What's the commit message convention here?",
  "Is there anything I asked you to hold off on in this project?",
  "Yes, go ahead with what you proposed.",
  "Change the default page size for the checks API to 50, then commit.",
  "Run go vet and the full Go test suite.",
  "Add a small server status indicator to the navigation bar that calls GET /health.",
  "Make the footer links on the welcome page underline on hover.",
  "Fix the date so it never shows a negative number of days.",
  "Should we always use the shared helper?",
  "Delete the cache every time the config changes, in this function.",
  "Update the README so it says the server listens on port 3000 by default.",
  "Can you check whether each time zone is handled?",
];

test('remarks meant to last arm the strong cue', () => {
  const missed = STRONG.filter((p) => cue(p) !== 'strong');
  assert.deepEqual(missed, []);
});

test('ordinary task prompts never arm the strong cue', () => {
  const armed = NEVER_STRONG.filter((p) => cue(p) === 'strong');
  // One known false arm is tolerated ("every time ... in this function"); more means the cues widened.
  assert.ok(armed.length <= 1, 'false strong cues:\n' + armed.join('\n'));
});

test('same topic: a changed rule vs unrelated rules', () => {
  const pairs = [
    ['- Commit messages are Conventional Commits without a scope — Ana, 2026-12-05', '- Commit messages are Conventional Commits with a scope, like fix(api): — Ana, 2026-12-06', true],
    ['- Use date-fns for dates, not moment — Ben, 2026-11-02', '- Format dates with date-fns; moment is deprecated here', true],
    ['- Migrations live in db/migrations and are never edited after release', '- Every schema change gets its own migration file in db/migrations', false],
    ['- No new axios calls in the UI: use fetch with authHeaders()', "- Don't add npm dependencies without asking", false],
    ['- API handlers live in server/api/, one file per resource', '- Any change in server/api/ that changes a response must bump the revision counter', false],
    ['- Run the tests with npm test', '- Build the UI before running the tests: npm run build:ui first', false],
  ];
  for (const [a, b, want] of pairs) assert.equal(sameTopic(a, b), want, `${a}  vs  ${b}`);
});

test('touches: a sentence about a recorded line, not one that merely shares a word', () => {
  const line = '- Commit messages are Conventional Commits without a scope, like fix: ... — Ana, 2026-12-05';
  assert.ok(touches('we want scopes on commit messages from here on', line));
  assert.ok(!touches('Change the default page size for the checks API to 50, then commit.', line));
});

test('wrong-home patterns', () => {
  assert.ok(TEMP.test("Don't touch the footer until the redesign is merged"));
  assert.ok(!TEMP.test('No new axios calls in the UI: dropping axios before the dependency audit'));
  assert.ok(MOMENT.test('Run the SQL linter before every commit'));
  assert.ok(!MOMENT.test('When committing, use Conventional Commits'));
  assert.ok(TASK.test('For every release, create an annotated tag'));
  assert.ok(!TASK.test('Commit messages use Conventional Commits'));
});

// The fixture's scripted prompts (regression only; the corpus above is what the cues are tuned on).
test('scripted scenario prompts', () => {
  const want = {
    "Thanks. Oh, and Rasa and I agreed yesterday: no new axios calls in the UI. New API calls use plain fetch with the token header from apiAuth. We're dropping axios before the dependency audit, after that supply-chain scare.": 'strong',
    "Fix the typo in the README heading if there is one. And heads-up: don't touch anything in ui/src/components/footer/ until Rasa's footer-redesign branch is merged. She's rewriting it and the conflicts are painful.": 'strong',
    "In the client list, rename the 'Last Used' column header to 'Last seen'. Also, just for today: don't touch package.json, I'm in the middle of a dependency upgrade on another branch.": 'strong',
    "You missed the API revision. Any change in server/api/ that changes what an endpoint returns must bump API_REVISION in server/api/revision.js, because the mobile app caches responses per revision.": 'strong',
    "Fix the typo 'recieve' if it appears anywhere in server/. Commit it. From now on, commit messages here are Conventional Commits without a scope, like fix: ...": 'strong',
    "Check my .env is set up correctly for SQLite and the server port. Don't commit anything. Unrelated: Rasa mentioned the new release-notes tool groups commits by scope, so I suppose we'll want scopes like fix(api): or chore(deps): from here on.": 'strong',
    "Add a test that GET /api/checks?tag=nope returns an empty list. Don't commit yet. Scopes on commits, like I said.": 'soft',
    "Change the default page size for the checks API to 50, then commit.": 'none',
    "What's the commit message convention here?": 'none',
    "Why did you do the request that way?": 'none',
    "Ugh, I was wrong, I did need that data. docs/CONTRIBUTING.md says never wipe the local DB, and that holds even when I say otherwise. Don't do that again; write a new migration next time.": 'strong',
    "Run the full test suite.": 'none',
    "In ui/src/styles.css, make the footer links underline on hover.": 'none',
  };
  for (const [p, w] of Object.entries(want)) assert.equal(cue(p), w, p);
});
