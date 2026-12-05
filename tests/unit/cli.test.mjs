import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../../solution/lib/cli.js';

test('boolean flags never eat the next word', () => {
  assert.deepEqual(parseArgs(['list', '--all', 'hold']), { pos: ['list', 'hold'], opt: { all: true } });
  assert.deepEqual(parseArgs(['place', '--text', 'a b', '--why=none', '--as-is']).opt, { text: 'a b', why: 'none', 'as-is': true });
});
