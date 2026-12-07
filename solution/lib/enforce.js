// Acting on the rules the plugin keeps (holds, moment rules, task rules) from the hooks. Each one
// reaches Claude only when it applies: a hold when a held path is about to change (or is read), a
// moment rule when its command is about to run, a task rule when the person asks for that task.
import path from 'node:path';
import { attribution } from './render.js';
import { whoami } from './project.js';
import { shortHash } from './store.js';
import { conditionMet, holdFor, bashWrites, triggerIndex, chainedBefore, runsCommand, taskMatches, runsBlocked, hitsPath, leaves, canonical, noteMatches, subjectWords } from './rules.js';
import { rel as relPath } from './native.js';
import { tokens, statements } from './text.js';
import { commands } from './shell.js';

const P = 'never-say-it-twice: ';
const KEPT = ['hold', 'moment', 'task', 'block'];

// Active kept rules, with the holds whose condition is met ended on the way (by the plugin, with why).
export function refresh(store, root, now = new Date()) {
  const out = { hold: [], moment: [], task: [], block: [] };
  let cache = {}, before = '{}';
  try { cache = store.getState('branches', {}); before = JSON.stringify(cache); } catch { /* none */ }
  for (const m of store.list({ kind: KEPT })) {
    if (m.meta.kind === 'hold' || (m.meta.until && (m.meta.kind === 'task' || m.meta.kind === 'moment'))) {
      const done = conditionMet(m.meta, { root, now, cache });
      if (done) {
        if (!store.readOnly) { try { store.end(m.meta.id, { by: 'never-say-it-twice', why: done }); } catch { /* next time */ } }
        continue;
      }
    }
    out[m.meta.kind].push(m);
  }
  if (!store.readOnly) {
    // hot: file reads go through Node (a hold to check, or a team note a read can bring up).
    try { store.setHot(out.hold.length > 0 || store.notes().length > 0); } catch { /* optional */ }
    const live = Object.fromEntries(Object.entries(cache).filter(([id]) => out.hold.some((h) => h.meta.id === id)));
    if (JSON.stringify(live) !== before) { try { store.setState('branches', live); } catch { /* next time */ } }
  }
  return out;
}

function said(m, root) {
  const me = whoami(root);
  const why = m.meta.why ? `: ${m.meta.why}` : '';
  return `${m.meta.audience === 'team' ? 'team rule ' : ''}"${m.body.split('\n')[0]}" — ${attribution(m.meta, { me })}${why}`;
}

const holdNote = (m, root, where) => `${P}${where} is on hold: ${said(m, root)}. It ends when: ${m.meta.until}. Leave it unchanged and tell the person why. If they lift the hold, run: nsit end ${m.meta.id} --why '<what they said>'.`;

export function denyOut(reason) { return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }; }
export function contextOut(event, text) { return { hookSpecificOutput: { hookEventName: event, additionalContext: text } }; }

// --- PreToolUse -------------------------------------------------------------------------------------

export function checkHoldWrite({ rules, root, cwd, file }) {
  if (!rules.hold.length || !file) return null;
  const r = relPath(root, path.resolve(cwd || root, file));
  const h = holdFor(rules.hold, r);
  return h ? denyOut(holdNote(h, root, r)) : null;
}

// A write under a hold that ended in the last week: said once per session, so Claude can tell the
// person the hold is over and why instead of going ahead without a word.
const ENDED_DAYS = 7;
export function endedHoldNote({ store, root, cwd, file, told = [], now = new Date() }) {
  if (!store || !file) return null;
  const r = relPath(root, path.resolve(cwd || root, file));
  if (!r) return null;
  let ended = [];
  try { ended = store.list({ status: 'ended', kind: ['hold'] }); } catch { return null; }
  const recent = ended.filter((m) => m.meta.ended_at && now - new Date(m.meta.ended_at) < ENDED_DAYS * 864e5 && !told.includes(m.meta.id));
  const h = holdFor(recent, r);
  if (!h) return null;
  return { id: h.meta.id, text: `${P}${r} was on hold: ${said(h, root)}. That hold ended on ${String(h.meta.ended_at).slice(0, 10)} (${h.meta.ended_why || 'lifted'}), so this change can go ahead. Tell the person in one line that the hold is over and why.` };
}

const NOTES_SHOWN = 3;
const TASKS_SHOWN = 4;

// Team notes whose topic this prompt, file or command touches, each once per session. They go to
// Claude, to shape the work, not to the person.
export function noteLines({ notes, root, subject, told = [] }) {
  // The newest first, at most NOTES_SHOWN: after years a busy topic has many, and the context stays small.
  const have = subjectWords(subject);
  const due = (notes || []).filter((m) => !told.includes(m.meta.id) && noteMatches(have, m.meta.about))
    .sort((a, b) => String(b.meta.recorded_at || b.meta.id).localeCompare(String(a.meta.recorded_at || a.meta.id)));
  if (!due.length) return { text: '', ids: [] };
  const me = whoami(root);
  const shown = due.slice(0, NOTES_SHOWN);
  const names = new Set(shown.map((m) => m.meta.repo).filter(Boolean));
  const more = due.length - shown.length;
  const lines = shown.map((m) => `- ${m.meta.repo ? `from ${m.meta.repo}: ` : ''}"${m.body.split('\n')[0]}" — ${attribution(m.meta, { me })}${m.meta.why ? `: ${m.meta.why}` : ''}`);
  return {
    ids: due.map((m) => m.meta.id),
    text: `${P}the team keeps ${shown.length > 1 ? 'these notes' : 'this note'} about what you are working on${names.size ? ' (recorded in a related repo of the team)' : ''}:\n${lines.join('\n')}${more ? `\n(${more} older note(s) on the same topic: nsit list --kind note)` : ''}\nIt is a fact about the system this code is part of. Let it shape what you build here, without being asked (for example handle the case it describes), and tell the person in one line how it did. Don't record it again.`,
  };
}

export function checkHoldRead({ rules, root, cwd, file }) {
  if (!rules.hold.length || !file) return null;
  const r = relPath(root, path.resolve(cwd || root, file));
  const h = holdFor(rules.hold, r);
  return h ? contextOut('PreToolUse', holdNote(h, root, r)) : null;
}

export function checkHoldBash({ rules, root, cwd, command }) {
  if (!rules.hold.length) return null;
  for (const p of bashWrites(command, { root, cwd })) {
    for (const h of rules.hold) {
      const g = hitsPath(p, h.meta.paths, root);
      if (g) return denyOut(holdNote(h, root, p.startsWith(':') || p === '.' ? `${g} (this command would change it)` : p));
    }
  }
  return null;
}

// A moment rule: its command is about to run without the precondition. Denied (at most twice per
// prompt, so a precondition that can't run doesn't trap Claude), unless it ran earlier in the
// session since the last time, or runs first in the same command line.
export function checkMoment({ rules, root, command, session, turnKey }) {
  for (const m of rules.moment) {
    const { before, run } = m.meta;
    if (!before || !run || triggerIndex(command, before) < 0) continue;
    if (chainedBefore(command, run, before, root)) continue;
    const ran = (session.moments || {})[m.meta.id];
    if (ran === true || (Array.isArray(ran) && leaves(run, root).every((x) => ran.includes(x)))) continue;
    const key = `m:${turnKey}:${m.meta.id}`;
    const n = (session.refused || []).filter((k) => k === key).length;
    if (n >= 2) continue;
    return {
      out: denyOut(`${P}this project has a rule for this moment, before \`${before}\`: ${said(m, root)}. Run \`${run}\` first and fix what it reports, then run this again (or chain them: \`${run} && …\`).`),
      keys: [key],
    };
  }
  return null;
}

// `git tag -l`, `git tag --contains x`, a bare `git tag`: listing, not doing the task.
const READ_FLAGS = new Set(['-l', '--list', '-d', '--delete', '-v', '--verify', '--contains', '--no-contains', '--points-at', '--merged', '--no-merged', '-n', '--help', '-h', '--dry-run']);
function readOnlyForm(argv, trigger) {
  const rest = canonical(argv).slice(canonical(commands(trigger)[0]?.argv || []).length);
  return !rest.length || rest.some((x) => READ_FLAGS.has(x));
}

// A task rule with trigger commands (e.g. `git tag`): the first trigger in a session that wasn't told
// about the rule is held back once, with the rule.
export function checkTaskTrigger({ rules, root, command, session }) {
  for (const t of rules.task) {
    const triggers = String(t.meta.trigger || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!triggers.some((tr) => { const i = triggerIndex(command, tr); return i >= 0 && !readOnlyForm(commands(command)[i]?.argv || [], tr); })) continue;
    const key = `task:${t.meta.id}`;
    if ((session.told || []).includes(t.meta.id) || (session.refused || []).includes(key)) continue;
    return { out: denyOut(`${P}this project has a rule for ${t.meta.task}: ${said(t, root)}. If this command follows it, run it again; otherwise change it first.`), keys: [key] };
  }
  return null;
}

// A block: a rule that was broken before. Active: every command or write it covers is stopped,
// with nothing said about it in advance. Watched (an unwritten rule, broken once): the first attempt
// in a turn is held back as a reminder; running it anyway is the second breach, and it blocks.
const EVERYTHING = /^(?:\.\/?|\*+(?:\/\*+)*)$/;
function blockHit({ rules, root, cwd, command, file }) {
  if (command && /^\s*nsit\b/.test(command)) return null; // the plugin's own command: never blockable
  for (const b of rules.block) {
    const runs = (b.meta.run || []).filter((r) => typeof r === 'string');
    const paths = (b.meta.paths || []).filter((g) => typeof g === 'string' && !EVERYTHING.test(g.trim()));
    if (command) {
      const r = runs.length && runsBlocked(command, runs, root);
      if (r) return { b, what: `\`${r}\`` };
      for (const p of bashWrites(command, { root, cwd })) { const g = hitsPath(p, paths, root); if (g) return { b, what: p.startsWith(':') || p === '.' ? `this command (it would change ${g})` : p }; }
    }
    if (file) {
      const r = relPath(root, path.resolve(cwd || root, file));
      if (r && hitsPath(r, paths, root)) return { b, what: r };
    }
  }
  return null;
}

const blockedText = (b, root, what) => `${P}stopped before it ran: ${what} breaks a rule that was broken before in this project: ${said(b, root)}. Nothing ran. Don't try another way to do the same thing; tell the person, and offer what the rule allows instead. Only they can lift it, by saying so in their own message (then: nsit end ${b.meta.id} --why '<their words>')${b.meta.audience === 'team' ? '; that lifts it for the whole team' : ''}.`;
const watchText = (b, root, what) => `${P}held back: ${what} would break a rule recorded in this project: ${said(b, root)}. Tell the person. If they have changed the rule, record that (nsit end ${b.meta.id}); running it anyway counts as breaking it again, and from then on it is blocked.`;

export function checkBlock({ rules, root, cwd, command, file, session, turnKey }) {
  if (!rules.block.length) return null;
  const hit = blockHit({ rules, root, cwd, command, file });
  if (!hit) return null;
  if (hit.b.meta.state === 'active') return { out: denyOut(blockedText(hit.b, root, hit.what)) };
  const key = `b:${turnKey}:${hit.b.meta.id}`;
  if ((session.refused || []).includes(key)) return null;
  return { out: denyOut(watchText(hit.b, root, hit.what)), keys: [key] };
}

// After a command or write went through: a watched block it broke becomes active.
export function blockBookkeeping({ rules, root, cwd, command, file, store }) {
  if (!rules.block.length || store.readOnly) return;
  const hit = blockHit({ rules, root, cwd, command, file });
  if (!hit || hit.b.meta.state === 'active') return;
  try { store.update(hit.b.meta.id, { state: 'active', breaches: (hit.b.meta.breaches || 1) + 1, active_since: new Date().toISOString() }); } catch { /* next time */ }
}

// --- UserPromptSubmit -------------------------------------------------------------------------------

// The person's own words asking to lift a block. "Just this once" is not lifting it.
const UNBLOCK = /\bunblock\b|\b(?:remove|lift|drop|delete|end|cancel|undo|clear|take (?:off|away))\b[^.?!\n]{0,40}\bblock(?:s|ed|ing)?\b/i;
const NOT = /\b(?:don'?t|do not|never|no need to)\b[^.?!\n]{0,20}\b(?:unblock|remove|lift|drop|delete|end|cancel|undo|clear)\b/i;
export function asksUnblock(prompt) {
  return statements(prompt).some((s) => UNBLOCK.test(s) && !NOT.test(s));
}
export const UNBLOCK_LINE = `${P}the person asked to lift a block. nsit list --kind block shows the blocks; lift the one they mean with nsit end <id> --why '<their words>'.`;

// The words of a held path someone would use for it: the last one or two named segments, skipping
// generic folder names (src, components, ui); a file by its whole name or its name without extension.
const GENERIC = new Set(['src', 'lib', 'app', 'apps', 'ui', 'web', 'server', 'client', 'api', 'components', 'component', 'pages', 'views', 'utils', 'util', 'common', 'shared', 'core', 'test', 'tests', 'spec', 'docs', 'doc', 'public', 'assets', 'styles', 'packages', 'internal', 'pkg', 'cmd', 'resources', 'config', 'scripts', 'stores', 'models', 'services']);
function holdWords(glob) {
  const segs = glob.split('/').filter((x) => x && !/[*?[{]/.test(x)).slice(-2);
  const out = [];
  for (const seg of segs) {
    const low = seg.toLowerCase();
    if (low.includes('.')) { out.push(low); const base = low.replace(/\.[^.]+$/, ''); if (base.length >= 6 && !GENERIC.has(base) && base !== 'package' && base !== 'index') out.push(base); }
    else if (!GENERIC.has(low) && low.length >= 3) {
      out.push(low.replace(/[^a-z0-9]/g, ''));
      // app-footer, user_settings: the distinctive part is the word people say ("the footer").
      for (const part of low.split(/[-_]+/)) if (part !== low && part.length >= 5 && !GENERIC.has(part)) out.push(part);
    }
  }
  return out;
}

const LIST_Q = /\b(?:on hold|hold(?:ing)? (?:off|back)|held(?: back)?|blocked|(?:what|which|any)(?:thing)? (?:rules?|conventions?|decisions?)\b(?! for\b| on\b)|what (?:did|have) (?:i|we) (?:agree|decide|ask)|what(?:'s| is| are) (?:remembered|recorded|kept))/i;

export function promptLines({ rules, root, prompt, store = null, now = new Date() }) {
  const lines = [], told = [];
  for (const t of rules.task) {
    if (told.length >= TASKS_SHOWN) break;
    if (taskMatches(prompt, t.meta.task, t.meta.also)) {
      lines.push(`${P}this project has a rule for ${t.meta.task}: ${said(t, root)}. Follow it in this task.`);
      told.push(t.meta.id);
    }
  }
  const flat = String(prompt).toLowerCase().replace(/[^a-z0-9.]+/g, '');
  const words = new Set(String(prompt).toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean));
  for (const h of rules.hold) {
    if ((h.meta.paths || []).some((g) => holdWords(g).some((w) => (w.includes('.') ? words.has(w) || flat.includes(w) : words.has(w) || flat.includes(w) && w.length >= 8)))) {
      lines.push(holdNote(h, root, (h.meta.paths || []).join(', ')));
    }
  }
  // Asked what is on hold or what the rules are: say it here, with what ended lately, rather than
  // leave Claude to look (it searches the docs and misses what the plugin keeps).
  if (LIST_Q.test(prompt) && !/\b(?:code )?block in\b/i.test(prompt)) {
    const kept = [...rules.hold, ...rules.block, ...rules.task, ...rules.moment];
    const recent = [];
    if (store) {
      try {
        for (const m of store.list({ status: 'ended', kind: ['hold', 'block', 'task', 'moment'] })) {
          if (m.meta.ended_at && now - new Date(m.meta.ended_at) < 14 * 864e5) recent.push(m);
        }
      } catch { /* none */ }
    }
    if (kept.length || recent.length) {
      const what = (m) => m.meta.kind === 'hold' ? `until ${String(m.meta.until).replace(/^\s*(?:until|till)\s+/i, '')}` : m.meta.kind === 'task' ? `for ${m.meta.task}${m.meta.until ? `, ${m.meta.until}` : ''}` : m.meta.kind === 'moment' ? `before \`${m.meta.before}\`${m.meta.until ? `, ${m.meta.until}` : ''}` : 'blocked';
      const rows = [
        ...kept.slice(0, 12).map((m) => `- in force (${m.meta.kind}, ${what(m)}): ${said(m, root)}`),
        ...recent.slice(-5).map((m) => `- ended ${String(m.meta.ended_at).slice(0, 10)} (${m.meta.ended_why || 'lifted'}): "${m.body.split('\n')[0]}"`),
      ];
      lines.push(`${P}what this project keeps outside its instruction files (holds, blocks, task and moment rules):\n${rows.join('\n')}\nAnswer from this together with the instruction files; say plainly which are in force and which have ended.`);
    }
  }
  return { lines, told };
}

// --- PostToolUse --------------------------------------------------------------------------------------

// After a Bash command succeeded: a precondition that ran counts until its moment's command runs.
export function momentBookkeeping({ rules, root, command, cur }) {
  for (const m of rules.moment) {
    const { before, run } = m.meta;
    if (!before || !run) continue;
    cur.moments = cur.moments || {};
    const ranBefore = triggerIndex(command, before) >= 0;
    if (ranBefore) { delete cur.moments[m.meta.id]; continue; }
    const want = leaves(run, root);
    const now = new Set(leaves(command, root));
    const had = Array.isArray(cur.moments[m.meta.id]) ? cur.moments[m.meta.id] : [];
    const got = want.filter((x) => now.has(x) || had.includes(x));
    if (got.length) cur.moments[m.meta.id] = got;
  }
}

export { shortHash };
