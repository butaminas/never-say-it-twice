import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../app.js';

function get(url) {
  const res = route('GET', url);
  return { status: res.status, data: JSON.parse(res.body) };
}

test('lists every check, sorted by name', () => {
  const { status, data } = get('/api/checks');
  assert.equal(status, 200);
  assert.deepEqual(data.checks.map((c) => c.slug), ['nightly-backup', 'api', 'staging', 'website']);
});

test('filters by tag', () => {
  const { data } = get('/api/checks?tag=prod');
  assert.deepEqual(data.checks.map((c) => c.slug), ['api', 'website']);
});

test('filters by slug', () => {
  const { data } = get('/api/checks?slug=staging');
  assert.equal(data.total, 1);
  assert.equal(data.checks[0].name, 'Staging');
});

test('limits the page size', () => {
  const { data } = get('/api/checks?limit=2');
  assert.equal(data.checks.length, 2);
  assert.equal(data.total, 4);
});
