// M3 end to end, without a model: stale instructions, removed commands, learning from a failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, write, ctxOf, reasonOf, git } from './flow.mjs';




test('session start reports instructions that no longer match the code', () => {
  const root = project();
  const s = session(root);
  const out = ctxOf(s.start());
  assert.match(out, /CLAUDE\.md line 7: `npm run dev` was removed/);
  // A project whose instructions are fine gets nothing.
  const lines = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').replace('Start the dev server with `npm run dev`.', 'Start the server with `npm run serve`.');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), lines);
  assert.equal(s.start(), null);
});

test('a command whose output says it was removed points at the line that recommends it', () => {
  const root = project();
  const s = session(root);
  s.prompt('Get the frontend running.');
  const out = ctxOf(s.post('Bash', { command: 'npm run dev' }, { stdout: '', stderr: 'npm run dev has been removed. Use npm run serve instead.\n' }));
  assert.match(out, /still recommends it.*CLAUDE\.md line 7|CLAUDE\.md line 7 still recommends it/);
  assert.equal(s.post('Bash', { command: 'npm run serve' }, { stdout: 'listening on 3000\n' }), null);
});

test('failed, then worked when run differently with no code change: a lesson is asked for once', () => {
  const root = project();
  const s = session(root);
  s.prompt('Run the tests for server/api and tell me if anything is broken.');
  s.fail('node --test server/api/', 'Exit code 1\nError: pattern build/*: no matching files found');
  s.post('Bash', { command: 'npm run build:ui' });
  s.post('Bash', { command: 'node --test server/api/' });
  const stop = s.stop();
  assert.equal(stop?.decision, 'block');
  assert.match(stop.reason, /record it as a lesson/);
  assert.equal(s.stop(true), null);

  // Fixed by editing code: an ordinary bug, no lesson.
  s.prompt('Run the tests again.');
  s.fail('node --test server/api/', 'Exit code 1\nAssertionError');
  s.post('Edit', { file_path: path.join(root, 'server/api/checks.js') });
  s.post('Bash', { command: 'node --test server/api/' });
  assert.equal(s.stop(), null);

  // Recorded already: no block.
  s.prompt('Run just the health test.');
  s.fail('node --test server/health.test.js', 'Exit code 1\nrefusing to run');
  s.post('Bash', { command: 'APP_MODE=test node --test server/health.test.js' });
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: 'x', new_string: '- Run health tests with APP_MODE=test — me, 2026-12-06: refuses otherwise' });
  assert.equal(s.stop(), null);

  // A command that is not found is not a lesson.
  s.prompt('Lint it.');
  s.fail('eslint .', 'Exit code 127\neslint: command not found');
  s.post('Bash', { command: 'npx eslint .' });
  assert.equal(s.stop(), null);
});
