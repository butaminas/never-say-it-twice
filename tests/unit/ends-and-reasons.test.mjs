// A task or moment rule said for a while ends like a hold; a reason the person never gave is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session } from './flow.mjs';
import { tmpdir } from './helpers.mjs';
import { localDate } from '../../solution/lib/render.js';

function memoryFile(data, id) {
  const hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.readFileSync(p, 'utf8').includes(id)) hits.push(p); } };
  walk(data);
  return hits.find((p) => p.endsWith('.md')) || hits[0];
}

test('a task rule "just for today" needs an end, gets one, shows it, and ends when the day is over', () => {
  const root = project();
  const s = session(root);
  const base = ['remember', '--kind', 'task', '--text', 'Just for today I keep my commits to one file each', '--who', 'me', '--why', 'none', '--task', 'commit'];
  const bare = s.nsit(...base);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr + bare.stdout, /reads as temporary \("for today"\)\. Add --until/);
  const r = s.nsit(...base, '--until', 'end of today');
  assert.equal(r.status, 0, r.stderr);
  const today = localDate(new Date());
  assert.match(r.stdout, new RegExp(`ends by itself after ${today}`));
  const id = r.stdout.match(/Recorded task (\S+) /)[1];
  assert.match(s.nsit('list').stdout, new RegExp(`for: commit; until: end of today \\(ends by itself after ${today}\\)`));
  // The day is over (its last day moved back): the next session ends it, as it would a hold.
  const f = memoryFile(s.data, id);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(`last_day: "${today}"`, 'last_day: "2026-01-01"'));
  const next = session(root, s.data);
  assert.doesNotMatch(next.nsit('list').stdout, new RegExp(id));
  assert.match(next.nsit('list', '--all').stdout, new RegExp(`${id}\\s+task \\(ended\\)`));
  // A lasting task rule needs no end.
  assert.equal(s.nsit('remember', '--kind', 'task', '--text', 'Every release gets a changelog check', '--who', 'me', '--why', 'none', '--task', 'release').status, 0);
});

test('a reason the person never said is refused; theirs, or none, is kept', () => {
  const root = project();
  const t = path.join(tmpdir(), 'transcript.jsonl');
  const user = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } });
  fs.writeFileSync(t, [
    user('Jonas from legal said yesterday: nobody touches templates/emails/ until he sends the approved list.'),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Legal is reviewing the email templates, I think.' }] } }),
    user('Also, Ana and I agreed to keep the CHANGELOG short because nobody reads long release notes.'),
  ].join('\n') + '\n');
  const s = session(root, undefined, { NSIT_TRANSCRIPT: t });
  const hold = (why) => s.nsit('remember', '--kind', 'hold', '--text', 'Nobody touches templates/emails/ until Jonas sends the approved list', '--who', 'Jonas', '--when', 'yesterday', '--why', why, '--until', 'Jonas sends the approved list', '--paths', 'templates/emails/**');
  const guess = hold('legal is reviewing the email templates');
  assert.equal(guess.status, 2);
  assert.match(guess.stderr + guess.stdout, /didn't give this reason/);
  assert.equal(hold('none').status, 0);
  // Their own reason, lightly reworded, is fine.
  const placed = s.nsit('place', '--kind', 'convention', '--text', 'Keep the CHANGELOG short', '--who', 'Ana, me', '--why', 'nobody reads long release notes', '--where', 'all');
  assert.equal(placed.status, 0, placed.stderr);
  assert.match(placed.stdout, /— Ana and .+: nobody reads long release notes/);
  assert.equal(s.nsit('place', '--kind', 'convention', '--text', 'Keep the CHANGELOG short', '--who', 'Ana, me', '--why', 'shorter changelogs speed up the release review', '--where', 'all').status, 2);
  // Their words in another form, with a filler word, are theirs ("database" said, "data" recorded).
  fs.appendFileSync(t, user("You wiped my local database again! Don't touch the footer until the redesign branch is merged.") + '\n');
  assert.equal(s.nsit('remember', '--kind', 'block', '--text', 'Never wipe the local database', '--who', 'me', '--why', 'it wipes local data', '--run', 'npm run db:fresh').status, 0);
  assert.equal(s.nsit('remember', '--kind', 'hold', '--text', "Don't touch the footer", '--who', 'me', '--why', 'the redesign branch is not merged yet', '--until', 'the redesign branch is merged', '--paths', 'ui/src/components/footer/**').status, 0);
});

test('session start hands nsit the transcript path, so the reason check runs in a real session', () => {
  const root = project();
  const s = session(root);
  const envFile = fs.readFileSync(s.env.CLAUDE_ENV_FILE, 'utf8');
  assert.ok(envFile.includes(`NSIT_TRANSCRIPT=`) && envFile.includes(s.base.transcript_path), envFile);
});

test('nsit refuses a block, a moment and a lesson whose command carries a .env password glued to a flag', () => {
  const root = project();
  fs.writeFileSync(path.join(root, '.env'), 'DB_PASSWORD=hunter2\n');
  const s = session(root);
  const block = s.nsit('remember', '--kind', 'block', '--text', 'Never drop the database', '--who', 'me', '--why', 'none', '--run', 'mysql -uroot -phunter2 -e "drop database app"');
  assert.equal(block.status, 3, block.stdout + block.stderr);
  const lesson = s.nsit('place', '--kind', 'lesson', '--text', 'Start the database before the tests', '--failed', 'mysql -uroot -phunter2 app', '--why', 'none');
  assert.equal(lesson.status, 3, lesson.stdout + lesson.stderr);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(s.data)) assert.ok(!fs.readFileSync(f, 'utf8').includes('hunter2'), f);
});
