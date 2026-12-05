import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, matchesAny } from '../../solution/lib/glob.js';

test('globs', () => {
  assert.ok(matches('ui/**', 'ui/src/a.js'));
  assert.ok(matches('ui/**', 'ui'));
  assert.ok(!matches('ui/**', 'uix/a.js'));
  assert.ok(matches('server/api/**/*.js', 'server/api/checks.js'));
  assert.ok(matches('server/api/**/*.js', 'server/api/v2/x.js'));
  assert.ok(!matches('server/api/*.js', 'server/api/v2/x.js'));
  assert.ok(matches('server/api', 'server/api/checks.js'));
  assert.ok(matches('server/api/', 'server/api/checks.js'));
  assert.ok(matches('**/*.test.js', 'a/b/c.test.js'));
  assert.ok(matches('**/*.test.js', 'c.test.js'));
  assert.ok(matches('package.json', 'package.json'));
  assert.ok(!matches('package.json', 'ui/package.json'));
  assert.ok(matches('*.{js,mjs}', 'x.mjs'));
  assert.ok(matches('data/app.sqlite', 'data/app.sqlite'));
  assert.ok(matchesAny(['a/**', 'b/**'], 'b/x'));
});
