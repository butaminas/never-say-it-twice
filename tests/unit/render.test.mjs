import test from 'node:test';
import assert from 'node:assert/strict';
import { relativeDay, attribution, resolveDay, localDate } from '../../solution/lib/render.js';

const now = new Date(2026, 11, 5, 15, 0, 0); // 2026-12-05 local

test('relative days', () => {
  assert.equal(relativeDay('2026-12-05', now), 'today');
  assert.equal(relativeDay('2026-12-04', now), 'yesterday');
  assert.equal(relativeDay('2026-12-02', now), '3 days ago');
  assert.equal(relativeDay('2026-11-01', now), '');
});

test('attribution names who, when, and the recorder when different', () => {
  assert.equal(attribution({ decided_by: ['Rasa'], recorded_by: 'Ana', said_at: '2026-12-04' }, { now }),
    'Rasa, yesterday (2026-12-04), recorded by Ana');
  assert.equal(attribution({ decided_by: ['Rasa', 'Ana'], recorded_by: 'Ana', said_at: '2026-12-04' }, { now, me: 'Ana' }),
    'Rasa and you, yesterday (2026-12-04)');
  assert.equal(attribution({ recorded_by: 'Ben', said_at: '2026-11-20' }, { now }), 'Ben, 2026-11-20');
});

test('resolveDay turns words into dates', () => {
  assert.equal(resolveDay('today', now), '2026-12-05');
  assert.equal(resolveDay('yesterday', now), '2026-12-04');
  assert.equal(resolveDay('2 days ago', now), '2026-12-03');
  assert.equal(resolveDay('2026-01-02', now), '2026-01-02');
  assert.equal(resolveDay('last week', now), null);
  assert.equal(localDate(now), '2026-12-05');
});
