// Regressions from the code reviews (M1 review: H1–H7, M1–M9), each reproduced before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied } from './flow.mjs';
import { cue } from '../../solution/lib/text.js';

const memDir = (s) => path.join(path.dirname(s.base.transcript_path), 'memory');

test('H1: an auto-memory save writes its file and then MEMORY.md, with or without a cue', () => {
  const root = project();
  const s = session(root);
  for (const prompt of ['Rename the Last Used header to Last Seen.', 'From now on, I prefer short answers.']) {
    s.prompt(prompt);
    const note = { file_path: path.join(memDir(s), 'user_prefs.md'), content: '---\nname: prefs\n---\nShort answers.\n' };
    let first = s.pre('Write', note);
    if (denied(first)) first = s.pre('Write', note); // a strong cue asks once
    assert.equal(denied(first), false, prompt);
    s.post('Write', note);
    const index = { file_path: path.join(memDir(s), 'MEMORY.md'), content: '- [Prefs](user_prefs.md) — short answers\n' };
    assert.equal(s.pre('Write', index), null, `MEMORY.md after: ${prompt}`);
  }
});

test('H1: once the project files hold this turn\'s remark, a copy in auto memory is refused', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, commit messages use Conventional Commits.');
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md') });
  const note = { file_path: path.join(memDir(s), 'commits.md'), content: 'Conventional Commits.\n' };
  assert.ok(denied(s.pre('Write', note)));
  assert.ok(denied(s.pre('Write', note)), 'firm');
});

test('M4: "yes" carries an unrecorded remark once, not down a chain of short replies', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, commit messages are Conventional Commits.');
  assert.equal(s.stop()?.decision, 'block');
  s.prompt('Yes, go ahead with what you proposed.');
  assert.equal(s.stop()?.decision, 'block', 'the carried turn still asks');
  for (const p of ['ok thanks', 'sure']) {
    s.prompt(p);
    assert.equal(s.stop(), null, p);
  }
});

test('M5: question-shaped prompts without a "?" record nothing; remarks still do', () => {
  for (const q of ['Explain why we never use axios in the UI.', 'Why do we never use axios in the UI', 'Tell me what Rasa and I agreed on axios.', 'Remind me: what was agreed about axios']) {
    assert.equal(cue(q), 'none', q);
  }
  for (const r of ['Do not touch ui/ until the redesign is merged.', 'You missed the API revision. Any change in server/api/ that changes what an endpoint returns must bump API_REVISION, from now on.', 'From now on, always run lint before committing.']) {
    assert.equal(cue(r), 'strong', r);
  }
});

test('H7: ordinary names and stock passwords from .env are usable in code and rules', () => {
  const root = project();
  fs.writeFileSync(path.join(root, '.env'), 'DB_PASSWORD=postgres\nS3_BUCKET=acme-prod-uploads-2024\nDATABASE_NAME=my_app_production_2\nAPP_KEY=base64:q3J5cHRvZ3JhcGhpY2tleTEyMzQ1Njc4OTBhYmNkZWY=\n');
  const s = session(root);
  s.prompt('Add the bucket to the server config.');
  const cfg = { file_path: path.join(root, 'server/config.js'), content: "export const bucket = process.env.S3_BUCKET || 'acme-prod-uploads-2024';\nexport const db = 'my_app_production';\n" };
  assert.equal(s.pre('Write', cfg), null);
  const rule = { file_path: path.join(root, 'CLAUDE.md'), old_string: '# ', new_string: '- Write migrations for postgres only.\n# ' };
  assert.equal(denied(s.pre('Edit', rule)), false);
  const r = s.nsit('place', '--kind', 'convention', '--text', 'Write migrations for postgres only', '--who', 'me', '--why', 'production runs postgres', '--where', 'all');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // The key itself is still refused, every time.
  const leak = { file_path: path.join(root, 'server/config.js'), content: "export const key = 'q3J5cHRvZ3JhcGhpY2tleTEyMzQ1Njc4OTBhYmNkZWY=';\n" };
  assert.ok(denied(s.pre('Write', leak)));
  assert.ok(denied(s.pre('Write', leak)));
});
