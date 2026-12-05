import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from './app.js';

test('health reports the database state', () => {
  const res = route('GET', '/health');
  assert.equal(res.status, 200);
  assert.ok(['ok', 'missing'].includes(JSON.parse(res.body).database));
});

test('unknown routes are 404', () => {
  assert.equal(route('GET', '/nope').status, 404);
});
