import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scan, describe, references, isRemovedScript } from '../../solution/lib/stale.js';
import { instructionFiles, ruleFrontmatter, isAlwaysLoaded } from '../../solution/lib/instructions.js';
import { REPO, tmpdir } from './helpers.mjs';

function stageFixture() {
  const d = tmpdir();
  fs.cpSync(path.join(REPO, 'tests/fixtures/shared-app'), d, { recursive: true });
  const g = (...a) => execFileSync('git', a, { cwd: d, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.invalid' } }).toString();
  g('init', '-q', '-b', 'main'); g('add', '-A'); g('commit', '-qm', 'init');
  return { d, g };
}

test('a removed npm script is found (it only prints a notice)', () => {
  const { d } = stageFixture();
  const f = scan(d);
  const dev = f.find((x) => x.kind === 'script-removed');
  assert.ok(dev, JSON.stringify(f));
  assert.equal(dev.file, 'CLAUDE.md');
  assert.match(describe(dev), /npm run dev` was removed/);
  assert.equal(f.length, 1, JSON.stringify(f));
});

test('a moved file and a renamed function are found', () => {
  const { d, g } = stageFixture();
  fs.mkdirSync(path.join(d, 'ui/src/util'), { recursive: true });
  fs.writeFileSync(path.join(d, 'ui/src/util/dates.js'), 'export function formatWhen(iso) { return iso; }\n');
  fs.appendFileSync(path.join(d, 'CLAUDE.md'), '- Format dates with `formatWhen()` from `ui/src/util/dates.js`.\n');
  g('add', '-A'); g('commit', '-qm', 'dates');
  fs.mkdirSync(path.join(d, 'ui/src/lib'), { recursive: true });
  g('mv', 'ui/src/util/dates.js', 'ui/src/lib/time.js');
  fs.writeFileSync(path.join(d, 'ui/src/lib/time.js'), 'export function formatTime(iso) { return iso; }\n');
  g('add', '-A'); g('commit', '-qm', 'move');
  const moved = scan(d).find((x) => x.kind === 'moved');
  assert.ok(moved);
  assert.equal(moved.to, 'ui/src/lib/time.js');
  assert.match(describe(moved), /moved to `ui\/src\/lib\/time.js`.*`formatWhen` is now `formatTime`/);
});

test('existing paths, folders and placeholders are not flagged', () => {
  const { d } = stageFixture();
  fs.appendFileSync(path.join(d, 'CLAUDE.md'), '- See `server/api/` and db/migrations/NNN_name.sql and https://example.com/a/b.js\n');
  assert.equal(scan(d).filter((x) => x.kind !== 'script-removed').length, 0);
});

test('references and removed scripts', () => {
  assert.deepEqual(references('Run `npm run db:migrate` then see server/app.js.').map((r) => r.type + ':' + r.ref).sort(),
    ['path:server/app.js', 'script:db:migrate']);
  assert.ok(isRemovedScript(`node -e "console.warn('x has been removed. Use y instead.')"`));
  assert.ok(isRemovedScript(`echo "deprecated: use make build instead" && exit 1`));
  assert.ok(!isRemovedScript('node scripts/build.mjs'));
  assert.ok(!isRemovedScript(`node scripts/db.mjs fresh # removed tables are re-created`));
});

test('instruction files and rule frontmatter', () => {
  const d = tmpdir();
  fs.mkdirSync(path.join(d, '.claude/rules/sub'), { recursive: true });
  fs.mkdirSync(path.join(d, 'server/api'), { recursive: true });
  fs.mkdirSync(path.join(d, 'node_modules/x'), { recursive: true });
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '# x\n');
  fs.writeFileSync(path.join(d, 'server/api/CLAUDE.md'), '# api\n');
  fs.writeFileSync(path.join(d, 'node_modules/x/CLAUDE.md'), '# no\n');
  fs.writeFileSync(path.join(d, '.claude/rules/a.md'), '---\npaths:\n  - "server/api/**"\n---\nrule\n');
  fs.writeFileSync(path.join(d, '.claude/rules/sub/b.md'), 'no frontmatter\n');
  assert.deepEqual(instructionFiles(d), ['.claude/rules/a.md', '.claude/rules/sub/b.md', 'CLAUDE.md', 'server/api/CLAUDE.md']);
  assert.deepEqual(ruleFrontmatter('---\npaths: ["a/**", \'b\']\n---\n').paths, ['a/**', 'b']);
  assert.equal(isAlwaysLoaded(d, '.claude/rules/a.md'), false);
  assert.equal(isAlwaysLoaded(d, '.claude/rules/sub/b.md'), true);
  assert.equal(isAlwaysLoaded(d, 'CLAUDE.md'), true);
  assert.equal(isAlwaysLoaded(d, 'server/api/CLAUDE.md'), false);
});

test('a removal notice in output, and the instruction lines that recommend the command', async () => {
  const { removalNotice, linesRecommending } = await import('../../solution/lib/stale.js');
  assert.equal(removalNotice('npm run dev has been removed. Use npm run serve instead.\n'), 'npm run dev has been removed. Use npm run serve instead.');
  assert.equal(removalNotice('Server listening on 3000\n'), null);
  const { d } = stageFixture();
  const hits = linesRecommending(d, 'npm run dev');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].file, 'CLAUDE.md');
  assert.equal(linesRecommending(d, 'npm run serve').length, 0);
});
