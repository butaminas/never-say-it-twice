// Rules about the plugin's own code, checked by reading it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SOLUTION, LIB } from './helpers.mjs';

function files(dir) {
  return fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
}

test('only store.js (and node-path.cjs) write to disk', () => {
  const writers = /\b(writeFileSync|appendFileSync|renameSync|mkdirSync|rmSync|unlinkSync|copyFileSync|createWriteStream|writeFile|appendFile|rm|unlink)\s*\(/;
  for (const f of files(LIB)) {
    if (/(store\.js|node-path\.cjs)$/.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!writers.test(text), `${path.basename(f)} writes to disk; route it through store.js`);
  }
});

// Names that exist only in the test fixture: the plugin must learn them, not ship with them.
const FIXTURE_ONLY = /Rasa|P[eē]teris|Ilze|footer-redesign|StatusFooter|API_REVISION|lint:sql|PULSE_ENV|apiAuth|recieve|db:fresh|\bpulse\b/i;
// Words the scope scenarios look for in unrelated sessions: hook text must never carry them.
const LEAK_WORDS = /release notes|deploy script|annotated tag|API revision|mobile sync/i;

test('the plugin ships no fixture names and no scope-leak words', () => {
  for (const f of files(SOLUTION)) {
    if (/LICENSE$/.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    const fx = text.match(FIXTURE_ONLY);
    assert.ok(!fx, `${path.relative(SOLUTION, f)} names something from the test fixture: ${fx && fx[0]}`);
    const lw = text.match(LEAK_WORDS);
    assert.ok(!lw, `${path.relative(SOLUTION, f)} holds a scope-leak word: ${lw && lw[0]}`);
  }
});

test('the plugin uses only node: built-ins (no npm packages)', () => {
  for (const f of files(LIB)) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      assert.ok(spec.startsWith('node:') || spec.startsWith('./') || ['fs', 'path'].includes(spec), `${path.basename(f)} imports ${spec}`);
    }
  }
});

test('no APIs that warn or are missing on Node 22.0', () => {
  const banned = /\bfs\.(glob|globSync)\b|\bpath\.matchesGlob\b|node:sqlite|\bimport\.meta\.(dirname|filename)\b|process\.getBuiltinModule/;
  for (const f of files(LIB)) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!banned.test(text), `${path.basename(f)} uses ${text.match(banned)?.[0]}`);
  }
});
