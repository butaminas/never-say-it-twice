// `nsit place`: where a lasting rule goes and the exact line, computed by code so Claude never formats
// a date or picks a file by guesswork. It writes nothing; Claude makes the edit, so the person sees it.
import fs from 'node:fs';
import path from 'node:path';
import { findSecrets, envNamesIn } from './secrets.js';
import { localDate } from './render.js';
import { whoami } from './project.js';
import { TEMP, MOMENT, TASK, sameTopic, topicScore, rulePart, PROV, matched, tokens } from './text.js';
import { instructionFiles, readSafe, mainFile, mainFileLines, LONG_LINES } from './instructions.js';
import { topFolders, folderOf, ruleFileFor, stripFrontmatterWithOffset } from './native.js';
import { commands } from './shell.js';
import { unsaidWords, unsaidRefusal } from './heard.js';

export class Refusal extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// --- who and when -----------------------------------------------------------------------------------

const ME = /^(?:me|i|myself|user|the user|you|the person|me \(the user\))$/i;

export function resolveWho(who, root) {
  const names = String(who || '').split(/\s*(?:,|&|\band\b|\+)\s*/i).map((s) => s.trim()).filter(Boolean)
    .map((n) => (ME.test(n) ? whoami(root) : n));
  const uniq = [...new Set(names)];
  if (!uniq.length) return null;
  return uniq.length === 1 ? uniq[0] : uniq.slice(0, -1).join(', ') + ' and ' + uniq[uniq.length - 1];
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// today | yesterday | N days ago | a weekday (the most recent one before today) | YYYY-MM-DD. Not the future.
export function resolveWhen(when, now = new Date()) {
  const w = String(when || 'today').trim().toLowerCase().replace(/[.!]+$/, '');
  const back = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return localDate(d); };
  if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return w <= localDate(now) ? w : null;
  if (/^(?:today|now|just now|this morning|this afternoon|this evening|tonight|earlier|earlier today)$/.test(w)) return back(0);
  if (/^(?:yesterday|last night|yesterday (?:morning|afternoon|evening))$/.test(w)) return back(1);
  let m = w.match(/^(\d+|a|one|two|three|four|five|six) days? ago$/);
  if (m) { const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[m[1]] ?? Number(m[1]); return back(n); }
  m = w.match(/^(?:last |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (m) { const diff = (now.getDay() - WEEKDAYS.indexOf(m[1]) + 7) % 7 || 7; return back(diff); }
  return null;
}

// --- the line ---------------------------------------------------------------------------------------

// A lesson learned from a failure says so instead of naming a person: "— learned when `npm test`
// failed, 2026-12-07: …". Nobody decided it; a command failed.
export function buildLine({ text, who, date, why, failed }) {
  const trimStop = (x) => String(x).trim().replace(/(?<!\.)\.$/, ''); // one full stop, not an ellipsis
  const rule = trimStop(String(text).trim().replace(/^[-*]\s+/, ''));
  const reason = why && !/^(?:none|-|n\/a|no reason)$/i.test(String(why).trim()) ? trimStop(why) : '';
  const by = failed ? `learned when \`${failed}\` failed` : who;
  return `- ${rule} — ${by}, ${date}${reason ? `: ${reason}` : ''}`;
}

// The failed command as it goes in the line: no `cd …`, no VAR=value (a value may be a secret), no
// absolute path (a home or temp folder means nothing to the next person), short.
export function failedCommand(raw) {
  const parts = commands(String(raw || '').replace(/`/g, ''))
    .filter((c) => !['cd', 'pushd', 'export', 'source', '.'].includes(path.basename(c.argv[0])))
    .map((c) => c.argv.map((a) => (/^(?:\/|~)/.test(a) ? path.basename(a) || a : a)).join(' '));
  let s = parts.join(' && ').replace(/\s+/g, ' ').trim();
  if (s.length > 55) s = s.slice(0, 55).replace(/\s+\S*$/, '') + ' …';
  return s || null;
}

// --- where it goes ----------------------------------------------------------------------------------


function folderList(root) { return topFolders(root).join(', ') || '(none)'; }

export function resolveWhere(where, root, text) {
  if (!where || where === true) {
    const dir = folderOf(root, text);
    throw new Refusal(2, dir
      ? `nsit place: the text names the folder ${dir}/. Add --where ${dir} to load the rule only there, or --where all if it applies to the whole project.`
      : `nsit place: add --where '<folder>' if the rule is about one folder, or --where all if it applies to the whole project. Top-level folders here: ${folderList(root)}.`);
  }
  const w = String(where).trim().replace(/^\.\//, '');
  if (/^(?:all|project|everywhere|\.|\/)$/i.test(w)) return { all: true };
  const given = w.replace(/\/\*\*.*$|\/\*.*$/, '').replace(/\/+$/, '');
  const base = onDisk(root, given);
  const isGlob = /[*?{[]/.test(w);
  let full;
  try { full = base && fs.statSync(path.join(root, base)); } catch { full = null; }
  if (!full || (!full.isDirectory() && (isGlob || !full.isFile()))) {
    throw new Refusal(2, `nsit place: --where '${w}' is not a folder in this project. Top-level folders here: ${folderList(root)}. Pass a folder (ui), a file, a glob (ui/**/*.js) or all.`);
  }
  if (full.isFile()) return { all: false, glob: base, dir: path.posix.dirname(base) === '.' ? base : path.posix.dirname(base) };
  return { all: false, glob: isGlob ? base + w.slice(given.length) : `${base}/**`, dir: base };
}

// The path as it is spelled on disk (UI → ui on a case-insensitive disk), or null if it isn't there:
// a paths: glob is matched case-sensitively, so it must use the real name.
function onDisk(root, rel) {
  const out = [];
  for (const seg of rel.split('/').filter((x) => x && x !== '.')) {
    let names;
    try { names = fs.readdirSync(path.join(root, ...out)); } catch { return null; }
    const name = names.find((n) => n === seg) || names.find((n) => n.toLowerCase() === seg.toLowerCase());
    if (!name) return null;
    out.push(name);
  }
  return out.join('/');
}

// --- finding a line to replace ----------------------------------------------------------------------

function ruleLines(root, file) {
  return stripFrontmatterWithOffset(readSafe(path.join(root, file))).lines
    .filter(({ line }) => line.trim() && !/^\s*#/.test(line) && !/^\s*```/.test(line) && !/^---\s*$/.test(line));
}

const backticked = (s) => [...String(s).matchAll(/`([^`]+)`/g)].map((m) => commands(m[1]).map((c) => c.argv.join(' ')).join(' && ')).filter(Boolean);

export function findSameTopic(root, target, text, kind) {
  const files = [target, ...instructionFiles(root).filter((f) => f !== target)];
  const cmds = kind === 'lesson' ? new Set(backticked(text)) : new Set();
  let best = null;
  for (const file of files) {
    for (const { n, line } of ruleLines(root, file)) {
      const score = topicScore(line, text);
      const sameCommand = cmds.size && backticked(line).some((c) => cmds.has(c));
      // A much longer plugin line holding nearly all of the new rule's words ("commit messages … without
      // a scope (e.g. …)") may be its earlier version, or a broader rule the new one only adds to: a
      // hint, not an instruction to replace.
      const close = sameTopic(line, text);
      const maybe = !close && PROV.test(line) && score.shared >= 3 && score.ratio >= 0.8;
      if (!close && !sameCommand && !maybe) continue;
      const rank = score.shared + (sameCommand ? 10 : 0) + (file === target ? 0.5 : 0);
      if (!best || rank > best.rank) best = { file, line: n, text: line, rank, plugin: PROV.test(line) && !maybe, sameCommand };
    }
  }
  return best;
}

// Looser than findSameTopic, for a hint only: lines a person may have reworded or that may say the
// opposite ("we don't use axios for new requests anymore…" vs "No new axios calls in the UI…").
// A line counts when it shares two words with the rule that are rare in the instruction files
// (axios, fetch), or three words of which one is rare. Code finds candidates; Claude, who reads them, decides.
export function relatedLines(root, text, skip = null, max = 3) {
  const want = tokens(rulePart(text));
  const all = [], seen = new Set();
  for (const file of instructionFiles(root)) {
    let real = file;
    try { real = fs.realpathSync(path.join(root, file)); } catch { /* as listed */ }
    if (seen.has(real)) continue; // CLAUDE.md as a link to AGENTS.md: one file
    seen.add(real);
    for (const { n, line } of ruleLines(root, file)) all.push({ file, line: n, text: line, t: tokens(rulePart(line)) });
  }
  const df = new Map();
  for (const l of all) for (const w of l.t) if (want.has(w)) df.set(w, (df.get(w) || 0) + 1);
  const rare = (w) => w.length >= 4 && (df.get(w) || 0) <= 2;
  const out = [];
  for (const l of all) {
    if (skip && l.file === skip.file && l.line === skip.line) continue;
    const shared = [...l.t].filter((w) => want.has(w));
    const r = shared.filter(rare).length;
    if (!(r >= 2 || (r >= 1 && shared.length >= 3))) continue;
    out.push({ ...l, rank: shared.length + r });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, max);
}

// Where a new line goes: after the last bullet of the section that holds the most related line, or of
// a section about conventions (commands for a lesson), else at the end.
export function insertionPoint(root, file, text, kind) {
  const all = readSafe(path.join(root, file)).split('\n');
  const sections = [];
  let cur = { heading: null, start: 0, lastBullet: null };
  all.forEach((line, i) => {
    if (/^#{1,6}\s/.test(line)) { sections.push(cur); cur = { heading: line.trim(), start: i, lastBullet: null }; return; }
    if (/^\s*[-*]\s/.test(line)) cur.lastBullet = i;
  });
  sections.push(cur);
  let best = null, bestShared = 0;
  for (const s of sections) {
    if (s.lastBullet == null) continue;
    for (let i = s.start; i <= s.lastBullet; i++) {
      const sh = topicScore(all[i], text).shared;
      if (sh > bestShared) { bestShared = sh; best = s; }
    }
  }
  if (!best || bestShared < 2) {
    const want = kind === 'lesson' ? /command|script|test|build|run/i : /convention|rule|guideline|decision|style/i;
    best = sections.find((s) => s.heading && want.test(s.heading) && s.lastBullet != null) || null;
  }
  if (!best) {
    let last = all.length;
    while (last > 0 && !all[last - 1].trim()) last--;
    return { after: last, heading: null };
  }
  return { after: best.lastBullet + 1, heading: best.heading };
}

export const HAND_LINE = 'Never add a `— name, date` ending to a line that has none: a person wrote it, and the ending would say they decided it today.';

// --- the whole command ------------------------------------------------------------------------------

export function place(opt, { root, envValues = [], now = new Date(), transcript = null }) {
  const kind = opt.kind;
  if (!['decision', 'convention', 'lesson'].includes(kind)) {
    throw new Refusal(2, 'nsit place: --kind must be decision, convention or lesson. For a hold, a task rule or a moment rule use: nsit remember --kind hold|task|moment');
  }
  if (!opt.text || opt.text === true) throw new Refusal(2, "nsit place: add --text '<the rule in one sentence, in the person's words>'");
  if (opt.failed !== undefined && kind !== 'lesson') throw new Refusal(2, 'nsit place: --failed is for a lesson learned from a failure (--kind lesson).');
  const failed = kind === 'lesson' && opt.failed !== undefined ? failedCommand(opt.failed === true ? '' : opt.failed) : null;
  if (opt.failed !== undefined && !failed) throw new Refusal(2, "nsit place: --failed takes the command that failed, e.g. --failed 'npm test'");
  if (!failed && (!opt.who || opt.who === true)) throw new Refusal(2, `nsit place: add --who '<who decided or said it>' (me = the person you are talking to; several: 'Ana, me')${kind === 'lesson' ? ", or --failed '<the command that failed>' for a lesson learned from a failure" : ''}`);
  if (!opt.why || opt.why === true) throw new Refusal(2, "nsit place: add --why '<the reason they gave>', or --why none if they gave none");
  // A lesson's reason comes from the failure and the code, not from the person.
  if (kind !== 'lesson' && unsaidWords(opt.why, transcript).length) throw new Refusal(2, unsaidRefusal('nsit place', opt.why));
  const date = resolveWhen(opt.when ?? 'today', now);
  if (!date) throw new Refusal(2, `nsit place: --when '${opt.when}' is not a day I can resolve. Use today, yesterday, 'N days ago', a weekday name, or YYYY-MM-DD.`);
  const said = [opt.text, opt.who, opt.why, opt.where, opt.failed].filter((x) => typeof x === 'string').join('\n');
  if (findSecrets(said, { envValues }).length) {
    const names = envNamesIn(said, envValues);
    throw new Refusal(3, `nsit place: the text holds what looks like a secret (${names.length ? `the value of ${names.join(', ')} from .env` : 'a password, key or token'}). Memories never hold a secret. Tell the person that value can't be kept. If the rule still says something useful without it, run this again with the value left out (name it instead, e.g. \"the staging DB password\"); if it doesn't, record nothing. Either way, say in one line what was saved and what wasn't.`);
  }
  if (!opt['as-is']) {
    const t = matched(TEMP, opt.text);
    if (t) throw new Refusal(4, `nsit place: this reads as temporary ("${t}"). A line in a project file never ends. Use: nsit remember --kind hold --until '<condition>' … If it is permanent after all, run the same command with --as-is.`);
    const m = matched(MOMENT, opt.text) || matched(TASK, opt.text);
    if (m) throw new Refusal(4, `nsit place: this reads as a rule for one kind of task or one moment ("${m}"). Use: nsit remember --kind task --task '<the kind of task>' … or --kind moment --before '<command>' … If it applies all the time, run the same command with --as-is.`);
  }
  const where = kind === 'lesson' ? { all: true } : resolveWhere(opt.where, root, opt.text);
  const who = failed ? null : resolveWho(opt.who, root);
  const line = buildLine({ text: opt.text, who, date, why: opt.why, failed });

  let target, isNew = false, glob = null;
  if (where.all) target = mainFile(root);
  else { ({ file: target, isNew } = ruleFileFor(root, where.glob)); glob = where.glob; }
  if (!isNew && !fs.existsSync(path.join(root, target))) isNew = true;

  const loaded = where.all ? 'loaded in every session' : where.glob === `${where.dir}/**` ? `loads only when files under ${where.dir}/ are read` : `loads only when files matching ${where.glob} are read`;
  const out = [`Target: ${target}${isNew ? ' (new' + (glob ? '; ' : ', ') + loaded + ')' : ` (${loaded})`}`];
  const same = findSameTopic(root, target, opt.text, kind);

  if (same && same.plugin && same.file === target) {
    out.push(`Line ${same.line} is an earlier version of this rule. Replace it with one Edit (old_string = the old line):`, '',
      `old: ${same.text.trim()}`, `new: ${line}`, '', "Don't keep both lines.");
    return { text: out.join('\n') + '\n', target, line, replaces: same };
  }
  // Merged only into a line the plugin wrote: a line a person wrote stays as it is (an ending on it
  // would say they decided all of it today), and the lesson goes right after it.
  if (same && same.sameCommand && kind === 'lesson' && same.file === target && !PROV.test(same.text)) {
    out.push(`Line ${same.line} is about the same command and was written by hand: leave it as it is. Add this line right after it (after line ${same.line}):`, '',
      line, '', "Don't add a `— name, date` ending to line " + same.line + ', and write this rule nowhere else.');
    return { text: out.join('\n') + '\n', target, line, after: same };
  }
  if (same && same.sameCommand && kind === 'lesson' && same.file === target) {
    const merged = buildLine({ text: `${rulePart(same.text).replace(/(?<!\.)\.$/, '')}. ${String(opt.text).trim()}`, who, date, why: opt.why, failed });
    out.push(`Line ${same.line} is about the same command. Replace it with one line that keeps what it says and carries the lesson (adjust the wording if needed, keep the end):`, '',
      `old: ${same.text.trim()}`, `new: ${merged}`, '', "Don't add a second line about the command.");
    return { text: out.join('\n') + '\n', target, line: merged, replaces: same };
  }
  if (isNew) {
    const body = glob ? `---\npaths:\n  - "${glob}"\n---\n\n${line}\n` : `${line}\n`;
    out.push('Create it with Write, exactly:', '', body.trimEnd(), '');
  } else {
    const at = insertionPoint(root, target, opt.text, kind);
    const size = where.all ? mainFileLines(root) : null;
    if (size && size.lines > LONG_LINES) {
      out.push(`${target} is already ${size.lines} lines (Claude Code's docs suggest under ${LONG_LINES}; longer files are followed less closely). Before adding: if a line there already covers this, edit that line instead; if the rule is really about one folder, run this again with --where <folder>. Add it only if neither fits.`, '');
    }
    out.push(at.heading ? `Add this line after line ${at.after}, the last bullet under "${at.heading}":` : `Add this line at the end (after line ${at.after}):`, '', line, '');
  }
  if (same && same.plugin) out.push(`Also delete line ${same.line} of ${same.file}, the earlier version of this rule.`);
  else if (same) {
    out.push(`Line ${same.line} of ${same.file} may be on the same topic: "${rulePart(same.text).slice(0, 120)}". If the new rule replaces it, edit that line instead of adding one.`);
    if (!PROV.test(same.text)) out.push(`That line was written by hand. If the new rule replaces all of it, put the line above in its place. If part of it still holds, keep that part as it is and add the line above after it. ${HAND_LINE}`);
  }
  else {
    const near = relatedLines(root, opt.text);
    if (near.length) {
      out.push(`${near.length > 1 ? 'These lines' : 'This line'} may say the same thing in other words, or the opposite:`,
        ...near.map((l) => `  ${l.file}:${l.line}: "${rulePart(l.text).slice(0, 140)}"`),
        'If the new rule repeats one, change nothing. If it changes or contradicts one, edit that line instead of adding a new one (keep the person\'s own wording where it still holds).',
        HAND_LINE);
    }
  }
  out.push("Don't write this rule anywhere else.");
  return { text: out.join('\n') + '\n', target, line, replaces: same };
}
