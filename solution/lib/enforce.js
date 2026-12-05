// Acting on the rules the plugin keeps (holds, moment rules, task rules) from the hooks. Each one
// reaches Claude only when it applies: a hold when a held path is about to change (or is read), a
// moment rule when its command is about to run, a task rule when the person asks for that task.
import path from 'node:path';
import { attribution } from './render.js';
import { whoami } from './project.js';
import { shortHash } from './store.js';
import { conditionMet, holdFor, bashWrites, triggerIndex, chainedBefore, runsCommand, taskMatches } from './rules.js';
import { rel as relPath } from './native.js';
import { tokens, statements } from './text.js';
import { commands } from './shell.js';

const P = 'never-say-it-twice: ';
const KEPT = ['hold', 'moment', 'task'];

// Active kept rules, with the holds whose condition is met ended on the way (by the plugin, with why).
export function refresh(store, root, now = new Date()) {
  const out = { hold: [], moment: [], task: [] };
  for (const m of store.list({ kind: KEPT })) {
    if (m.meta.kind === 'hold') {
      const done = conditionMet(m.meta, { root, now });
      if (done) {
        if (!store.readOnly) { try { store.end(m.meta.id, { by: 'never-say-it-twice', why: done }); } catch { /* next time */ } }
        continue;
      }
    }
    out[m.meta.kind].push(m);
  }
  if (!store.readOnly) { try { store.setHot(out.hold.length > 0); } catch { /* optional */ } }
  return out;
}

function said(m, root) {
  const me = whoami(root);
  const why = m.meta.why ? `: ${m.meta.why}` : '';
  return `"${m.body.split('\n')[0]}" — ${attribution(m.meta, { me })}${why}`;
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

export function checkHoldRead({ rules, root, cwd, file }) {
  if (!rules.hold.length || !file) return null;
  const r = relPath(root, path.resolve(cwd || root, file));
  const h = holdFor(rules.hold, r);
  return h ? contextOut('PreToolUse', holdNote(h, root, r)) : null;
}

export function checkHoldBash({ rules, root, cwd, command }) {
  if (!rules.hold.length) return null;
  for (const p of bashWrites(command, { root, cwd })) {
    const h = holdFor(rules.hold, p) || rules.hold.find((x) => (x.meta.paths || []).some((g) => g.replace(/\/\*\*$/, '').startsWith(p + '/')));
    if (h) return denyOut(holdNote(h, root, p));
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
    if ((session.moments || {})[m.meta.id]) continue;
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

// A task rule with trigger commands (e.g. `git tag`): the first trigger in a session that wasn't told
// about the rule is held back once, with the rule.
export function checkTaskTrigger({ rules, root, command, session }) {
  for (const t of rules.task) {
    const triggers = String(t.meta.trigger || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!triggers.some((tr) => triggerIndex(command, tr) >= 0)) continue;
    const key = `task:${t.meta.id}`;
    if ((session.told || []).includes(t.meta.id) || (session.refused || []).includes(key)) continue;
    return { out: denyOut(`${P}this project has a rule for ${t.meta.task}: ${said(t, root)}. If this command follows it, run it again; otherwise change it first.`), keys: [key] };
  }
  return null;
}

// --- UserPromptSubmit -------------------------------------------------------------------------------

const LIST_Q = /\b(?:on hold|hold(?:ing)? off|held|remember(?:ed)?|recorded|rules?|conventions?|decisions?|agreed)\b/i;

export function promptLines({ rules, root, prompt }) {
  const lines = [], told = [];
  const said_ = statements(prompt).join(' ');
  for (const t of rules.task) {
    if (taskMatches(said_, t.meta.task)) {
      lines.push(`${P}this project has a rule for ${t.meta.task}: ${said(t, root)}. Follow it in this task.`);
      told.push(t.meta.id);
    }
  }
  const words = tokens(prompt);
  for (const h of rules.hold) {
    const pathWords = new Set((h.meta.paths || []).flatMap((g) => g.split(/[/*.{},]+/)).filter((w) => w.length >= 4).map((w) => [...tokens(w)][0]).filter(Boolean));
    if ([...pathWords].some((w) => words.has(w))) lines.push(holdNote(h, root, (h.meta.paths || []).join(', ')));
  }
  if (/\?\s*$/.test(prompt.trim()) && LIST_Q.test(prompt) && (rules.hold.length + rules.moment.length + rules.task.length)) {
    lines.push(`${P}\`nsit list\` shows the holds and the task and moment rules this project keeps (\`nsit list --all\` includes ended ones).`);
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
    const ranRun = commands(command).some((c) => runsCommand(c.argv.join(' '), run, root));
    const ranBefore = triggerIndex(command, before) >= 0;
    if (ranBefore) delete cur.moments[m.meta.id];
    else if (ranRun) cur.moments[m.meta.id] = true;
  }
}

export { shortHash };
