import test from 'node:test';
import assert from 'node:assert/strict';
import { serialize, parse } from '../../solution/lib/frontmatter.js';

test('round trip keeps types and the body', () => {
  const meta = { format: 1, id: '20261205-abcdef', kind: 'hold', decided_by: ['Rasa'], scope: { paths: ['ui/**'] }, until: null };
  const text = serialize(meta, 'Do not touch it.\nWhy: redesign.');
  const back = parse(text);
  assert.deepEqual(back.meta, meta);
  assert.equal(back.body, 'Do not touch it.\nWhy: redesign.');
});

test('values with colons, quotes and newlines survive', () => {
  const meta = { note: 'a: "b"\nc', n: 3, ok: true };
  assert.deepEqual(parse(serialize(meta, '')).meta, meta);
});

test('rejects files without frontmatter and bad keys', () => {
  assert.throws(() => parse('hello'));
  assert.throws(() => serialize({ 'Bad Key': 1 }));
});
