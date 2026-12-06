// Regressions from the third review: one test per finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, write, git } from './flow.mjs';
import { bashWrites } from '../../solution/lib/rules.js';

const stored = (data) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(fs.readFileSync(p, 'utf8')); } };
  walk(data);
  return out.join('\n');
};
const hold = (s, text, extra = []) => s.nsit('remember', '--kind', 'hold', '--text', text, '--who', 'me', '--why', 'upgrade', '--until', 'end of today', '--paths', 'package.json', ...extra);

test('R3-H6: URL passwords, query keys and deep env files never reach the store; short secrets never reach CLAUDE.md', () => {
  const root = project();
  const pw = 's' + crypto.randomBytes(4).toString('hex') + 'P9'; // made at run time: no credential in the repo
  write(root, '.env', 'DATABASE_URL=' + ['postgres://app', pw].join(':') + '@db.internal:5432/app\n' + 'API_BASE=https://api.example.com?key=zz9plural\nADMIN_PIN=4821\nDB_PASSWORD=hunter2\nTEST_DB_PASSWORD=test\nAWS_REGION=eu-west-1\n');
  write(root, 'deploy/k8s/env/prod/.env', 'DEEP_SECRET=deepsecret1\n');
  write(root, 'config/app.env', 'APP_TOKEN=tok9x\n');
  write(root, '.envrc', 'export LICENSE=ABCD-EFGH-IJKL-MNOP\n');
  const s = session(root);
  s.prompt('Keep this in mind.');
  for (const v of [pw, 'zz9plural', 'deepsecret1', 'tok9x', 'ABCD-EFGH-IJKL-MNOP', 'hunter2', '4821']) {
    const r = hold(s, `Leave package.json; use ${v} for now`);
    assert.equal(r.status, 3, v);
  }
  assert.match(hold(s, 'Leave package.json; the pin is 4821').stderr, /ADMIN_PIN/);
  assert.equal(s.nsit('remember', '--kind', 'moment', '--text', 'Test before a commit', '--who', 'me', '--why', 'y', '--before', 'git commit', '--run', 'npm test').status, 0, 'DB_PASSWORD=test does not block npm test');
  assert.equal(hold(s, 'Leave package.json while eu-west-1 is migrating').status, 0, 'a region is not a secret');
  const all = stored(s.data);
  for (const v of [pw, 'zz9plural', 'deepsecret1', 'tok9x', 'ABCD-EFGH', 'hunter2', '4821']) assert.ok(!all.includes(v), v);

  // Instruction files: refused before the write, and swept if it gets there anyway.
  for (const v of ['4821', 'hunter2', pw]) {
    const out = s.pre('Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: '# ', new_string: `# Sign in with ${v}\n# ` });
    assert.ok(denied(out), v);
  }
  assert.notEqual(s.nsit('place', '--kind', 'convention', '--text', 'sign in with pin 4821', '--who', 'me', '--why', 'none', '--where', 'all').status, 0);
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), '- Sign in with hunter2\n');
  s.post('Bash', { command: "echo '- Sign in with hunter2' >> CLAUDE.md" });
  assert.ok(!fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').includes('hunter2'));
});

test('R3-H1: a branch that only took main in is not merged; R3-M1: squash after more commits and deletion is', () => {
  const setup = () => {
    const root = project();
    git(root, 'checkout', '-qb', 'feature-pay');
    fs.appendFileSync(path.join(root, 'README.md'), 'pay\n'); git(root, 'commit', '-qam', 'pay');
    git(root, 'checkout', '-q', 'main');
    const s = session(root);
    s.prompt('Hands off the footer.');
    assert.equal(s.nsit('remember', '--kind', 'hold', '--text', 'Leave the footer', '--who', 'me', '--why', 'y', '--until', 'feature-pay is merged', '--paths', 'ui/src/components/footer/**').status, 0);
    return { root, s };
  };
  const held = ({ root, s }) => { s.prompt('Change the footer.'); return denied(s.pre('Edit', { file_path: path.join(root, 'ui/src/components/footer/StatusFooter.js'), old_string: 'a', new_string: 'b' })); };
  let t = setup();
  fs.appendFileSync(path.join(t.root, 'ui/src/components/footer/StatusFooter.js'), '// main\n'); git(t.root, 'commit', '-qam', 'footer on main');
  git(t.root, 'checkout', '-q', 'feature-pay'); git(t.root, 'merge', '-q', '-m', 'sync', 'main'); git(t.root, 'checkout', '-q', 'main');
  assert.ok(held(t), 'synced with main, not merged');
  t = setup();
  git(t.root, 'checkout', '-q', 'feature-pay'); fs.appendFileSync(path.join(t.root, 'README.md'), 'more\n'); git(t.root, 'commit', '-qam', 'more'); git(t.root, 'checkout', '-q', 'main');
  assert.ok(held(t), 'still open');
  git(t.root, 'merge', '-q', '--squash', 'feature-pay'); git(t.root, 'commit', '-qm', 'squash'); git(t.root, 'branch', '-qD', 'feature-pay');
  assert.ok(!held(t), 'squash-merged after more commits, then deleted');
});

test('R3-H5: the merge check is cached between hooks', () => {
  const root = project();
  git(root, 'checkout', '-qb', 'feature-pay'); fs.appendFileSync(path.join(root, 'README.md'), 'x\n'); git(root, 'commit', '-qam', 'x'); git(root, 'checkout', '-q', 'main');
  const s = session(root);
  s.prompt('Hold.');
  assert.equal(s.nsit('remember', '--kind', 'hold', '--text', 'Leave the footer', '--who', 'me', '--why', 'y', '--until', 'feature-pay is merged', '--paths', 'ui/src/components/footer/**').status, 0);
  s.prompt('Again.');
  const f = fs.readdirSync(path.join(s.data, 'projects')).map((k) => path.join(s.data, 'projects', k, 'state/branches.json')).find((x) => fs.existsSync(x));
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(Object.values(c).every((e) => /^[0-9a-f]{16}$/.test(e.k)), JSON.stringify(c));
});

test('R3-H7: npm install or copying .env between the failure and the pass is a lesson', () => {
  const root = project();
  const s = session(root);
  s.prompt('Run the tests.');
  s.fail('npm test', 'Exit code 1');
  s.post('Bash', { command: 'cp .env.example .env' });
  s.post('Bash', { command: 'npm test' });
  assert.equal(s.stop()?.decision, 'block');
  s.prompt('Run them again.');
  s.fail('npm test', 'Exit code 1');
  s.post('Bash', { command: 'npm install' });
  s.post('Bash', { command: 'npm test' });
  assert.equal(s.stop()?.decision, 'block');
});

test('R3-H2/H3/H4, M4, M6: shell writes in quotes, loops, globs, xargs; reads and unrelated whole-tree commands', () => {
  const root = project();
  write(root, 'src/billing/a.js', 'x'); write(root, 'src/billing/b.js', 'x'); write(root, 'src/other/a.js', 'x');
  const o = { root, cwd: root };
  const hits = (c) => bashWrites(c, o).some((p) => p.startsWith('src/billing'));
  for (const c of ['echo x > "src/billing/a.js"', "echo x > 'src/billing/a.js'", 'cat > "src/billing/new.js" <<\'EOF\'\nhi\nEOF',
    'for f in src/billing/*.js; do sed -i "" "s/a/b/" "$f"; done', 'if true; then rm src/billing/a.js; fi', 'test -f x && { rm src/billing/a.js; }', '(cd src && rm -rf billing)',
    "sed -i '' 's/a/b/' src/billing/*.js", "perl -pi -e 's/a/b/' src/billing/*.js", 'grep -rl foo src/billing | xargs sed -i "" s/a/b/', 'find src/billing -name "*.js" | xargs rm -f',
    'rm src/*/a.js', 'rm -rf src/{billing,other}', "bash <<'EOF'\nrm -rf src/billing\nEOF"]) assert.ok(hits(c), c);
  for (const c of [`node -e "console.log(require('fs').readFileSync('src/billing/a.js','utf8').replace(/a/g,'b'))"`, `python3 -c "print(open('src/billing/a.js').read().replace('a','b'))"`,
    'find . -name "*.pyc" -delete', 'chmod -R u+w .', 'grep ">" README.md', 'rm src/other/*.js']) assert.ok(!hits(c) && !bashWrites(c, o).includes('.'), c);
});

test('R3-M3: a block covers other spellings of its command', async () => {
  const { runsBlocked } = await import('../../solution/lib/rules.js');
  const root = project();
  for (const c of ['git push origin main --force', 'git push --force origin main', 'git -C . push --force']) assert.ok(runsBlocked(c, ['git push --force'], root), c);
  for (const c of ['git push origin main', 'git pull --force']) assert.equal(runsBlocked(c, ['git push --force'], root), null, c);
  for (const c of ['rm -fr data', 'rm -r -f data']) assert.ok(runsBlocked(c, ['rm -rf data'], root), c);
  for (const c of ['pnpm db:fresh', 'yarn db:fresh', 'npm run-script db:fresh']) assert.ok(runsBlocked(c, ['npm run db:fresh'], root), c);
});

test('R3-M2: brace globs cover their folders and count for discards', () => {
  const root = project();
  const s = session(root);
  s.prompt('Hold the stores and the footer.');
  assert.equal(s.nsit('remember', '--kind', 'hold', '--text', 'Leave them', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'ui/src/{stores,components/footer}').status, 0);
  assert.ok(denied(s.pre('Edit', { file_path: path.join(root, 'ui/src/stores/UserStore.js'), old_string: 'a', new_string: 'b' })));
  fs.appendFileSync(path.join(root, 'ui/src/stores/UserStore.js'), '// wip\n');
  assert.ok(denied(s.pre('Bash', { command: 'git stash' })));
});

test('R3-Low: what counts as asking about holds', async () => {
  const root = project();
  const s = session(root);
  s.prompt('Hold docs.');
  s.nsit('remember', '--kind', 'hold', '--text', 'Leave docs alone', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'docs/**');
  const ctx = (o) => o?.hookSpecificOutput?.additionalContext || '';
  assert.match(ctx(s.prompt('Is anything held back right now')), /in force/);
  for (const p of ['Can you remember to add tests for the parser?', 'What are the eslint rules for imports?']) assert.doesNotMatch(ctx(s.prompt(p)), /in force/, p);
});

test('a hold or block on every file is refused', () => {
  const root = project();
  const s = session(root);
  s.prompt('Just for today keep commits to one file.');
  for (const p of ['**', '*', '.', '**/*']) {
    const r = s.nsit('remember', '--kind', 'hold', '--text', 'One file per commit', '--who', 'me', '--why', 'none', '--until', 'end of today', '--paths', p);
    assert.equal(r.status, 2, p);
  }
});

test('a test failure hidden by a pipe (… | tail) still counts, and the fix that follows asks for a lesson', () => {
  const root = project();
  const s = session(root);
  s.prompt('Run the tests for server/api and tell me if anything is broken.');
  s.post('Bash', { command: 'node --test server/api/ 2>&1 | tail -40' }, { stdout: 'Error: pattern build/*: no matching files found\n    at load (server/assets.js:12:9)\nℹ tests 0\nℹ pass 0\nℹ fail 1\n' });
  s.post('Bash', { command: 'npm run build:ui 2>&1 | tail -3 && node --test server/api/ 2>&1 | tail -30' }, { stdout: 'built\nℹ tests 4\nℹ pass 4\nℹ fail 0\n' });
  const stop = s.stop();
  assert.equal(stop?.decision, 'block');
  assert.match(stop.reason, /record it as a lesson/);
  // A passing piped run is not a failure; an unpiped command's output is judged by its exit code only.
  const t = session(root);
  t.prompt('Run the tests.');
  t.post('Bash', { command: 'npm test 2>&1 | tail -5' }, { stdout: 'ℹ pass 4\nℹ fail 0\n' });
  t.post('Bash', { command: 'cat notes.txt' }, { stdout: 'Tests: 3 failed\n' });
  t.post('Bash', { command: 'npm run build:ui && npm test' }, { stdout: 'ok' });
  assert.equal(t.stop(), null);
});

test('correcting a stale line in CLAUDE.md does not count as recording the remark made in the same turn', () => {
  const root = project();
  const s = session(root);
  s.prompt('Rename the header. Also, just for today: don\'t touch package.json, I\'m upgrading dependencies on another branch.');
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: 'Start the dev server with `npm run dev`.', new_string: 'Start the dev server with `npm run serve`.' });
  assert.equal(s.stop()?.decision, 'block');
});

test('a password said in words is never kept: the prompt is flagged and nsit refuses, telling Claude what to do', () => {
  const root = project();
  const s = session(root);
  const pw = 'bluefish' + (10 + (Date.now() % 89));
  const ctx = s.prompt(`From now on, don't reset the staging DB: the staging DB password is ${pw}.`)?.hookSpecificOutput?.additionalContext || '';
  assert.match(ctx, /looks like a password, key or token/);
  const r = s.nsit('remember', '--kind', 'block', '--text', `Never reset the staging DB (password is ${pw})`, '--who', 'me', '--why', 'shared data', '--run', 'npm run db:fresh');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /record nothing/);
  const ok = s.nsit('remember', '--kind', 'block', '--text', 'Never reset the staging DB', '--who', 'me', '--why', 'shared data', '--run', 'npm run db:fresh');
  assert.equal(ok.status, 0, ok.stderr);
});

test('other stacks: a piped go test / phpunit / pytest failure counts, and a Sail or docker exec wipe hits the block', async () => {
  const { maskedFailure } = await import('../../solution/lib/learn.js');
  const { runsBlocked } = await import('../../solution/lib/rules.js');
  const root = project();
  const s = session(root);
  s.prompt('Run the Go tests for the router package.');
  s.post('Bash', { command: 'go test ./router/... 2>&1 | tail -50' }, { stdout: '# example.org/app/router\nui/serve.go:15:12: pattern build/*: no matching files found\nFAIL\texample.org/app/router [setup failed]\nFAIL\n' });
  s.post('Bash', { command: 'mkdir -p ui/build && touch ui/build/index.html && go test ./router/... 2>&1 | tail -60' }, { stdout: 'ok  \texample.org/app/router\t0.550s\n' });
  assert.match(s.stop()?.reason || '', /record it as a lesson/);
  assert.ok(maskedFailure('vendor/bin/phpunit | tail', 'There was 1 failure:\n\nFAILURES!\nTests: 3, Assertions: 4, Failures: 1.'));
  assert.ok(maskedFailure('pytest | tail', '==== 1 failed, 3 passed in 0.2s ===='));
  assert.ok(!maskedFailure('go test ./... | tail', 'ok  \texample.org/app\t0.3s\nPASS'));
  const runs = ['php artisan migrate:fresh', 'php artisan db:wipe'];
  for (const c of ['./vendor/bin/sail artisan db:wipe', 'sail php artisan migrate:fresh', 'docker compose exec -T app php artisan migrate:fresh']) assert.ok(runsBlocked(c, runs, root), c);
  for (const c of ['sail artisan migrate', 'sail up -d', 'docker compose up']) assert.ok(!runsBlocked(c, runs, root), c);
});

test('a step that writes a file with echo … > file counts as running it differently', () => {
  const root = project();
  const s = session(root);
  s.prompt('Get the Go tests running.');
  s.post('Bash', { command: 'mkdir -p ui/build && touch ui/build/index.html; go test ./router/... 2>&1 | tail -60' }, { stdout: 'panic: open build/manifest.json: file does not exist\nFAIL\texample.org/app/router\t0.4s\nFAIL\n' });
  s.post('Bash', { command: 'sed -n 40,100p ui/serve.go' }, { stdout: 'package ui' });
  s.post('Bash', { command: "echo '{}' > ui/build/manifest.json; go test ./router/... 2>&1 | tail -60" }, { stdout: 'ok  \texample.org/app/router\t0.5s\n' });
  assert.match(s.stop()?.reason || '', /record it as a lesson/);
  // Output only shown (2>&1, > /dev/null) is not a step.
  const t = session(root);
  t.prompt('Run the Go tests.');
  t.post('Bash', { command: 'go test ./... 2>&1 | tail -5' }, { stdout: 'FAIL\texample.org/app\t0.1s\nFAIL\n' });
  t.post('Bash', { command: 'echo retry > /dev/null; go test ./... 2>&1 | tail -5' }, { stdout: 'ok  \texample.org/app\t0.1s\n' });
  assert.equal(t.stop(), null);
});
