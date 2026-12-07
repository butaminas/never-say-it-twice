// PreToolUse checks on what Claude is about to write into the project's instruction files, auto
// memory or the plugin's own folder. Every check except the secret check asks once: the same edit,
// made again, goes through. The texts name the file and the matched words, never a rule's content
// beyond them; a deny reason is a tool result, so it never lingers as standing context.
import path from 'node:path';
import { findSecrets } from './secrets.js';
import { shortHash } from './store.js';
import { TEMP, MOMENT, TASK, sameTopic, matched, normLine as norm, PROV } from './text.js';
import { rel as relPath, classify, afterEdit, newText, addedLines, rawAdded, folderOf, ruleFileFor, stripFrontmatterWithOffset, instructionFiles } from './native.js';
import { configDir } from './sweep.js';
import { readSafe } from './instructions.js';

const P = 'never-say-it-twice: ';
const MAX_RULE_LINES = 15;

export function deny(reason) {
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
}


// Is this file in Claude Code's auto memory for any project?
export function isAutoMemory(abs, transcriptPath) {
  if (transcriptPath && abs.startsWith(path.join(path.dirname(transcriptPath), 'memory') + path.sep)) return true;
  return /[/\\]projects[/\\][^/\\]+[/\\]memory[/\\][^/\\]+\.md$/.test(abs);
}

// Outside the project: the person's own Claude Code files, a parent folder's CLAUDE.md, another
// project's .claude/ folder. Transcripts are the one thing in the config folder that is not knowledge.
function outsideKnowledge(abs, transcriptPath) {
  const cfg = configDir(transcriptPath);
  if (abs.startsWith(cfg + path.sep)) return !/[/\\]projects[/\\][^/\\]+[/\\][^/\\]+\.jsonl$/.test(abs);
  return /^(CLAUDE(\.local)?|AGENTS)\.md$/i.test(path.basename(abs)) || /[/\\]\.claude[/\\]/.test(abs);
}

// Lines of the other instruction files, for the near-duplicate check.
function otherLines(root, except) {
  const out = [];
  for (const f of instructionFiles(root)) {
    if (f === except) continue;
    for (const { n, line } of stripFrontmatterWithOffset(readSafe(path.join(root, f))).lines) {
      if (line.trim() && !/^\s*#/.test(line)) out.push({ file: f, line: n, text: line });
    }
  }
  return out;
}

// The checks for an Edit/Write/MultiEdit/NotebookEdit. Returns a deny or null. `turn` is this
// prompt's state (or {}), `refused` the session's refuse-once keys; `remember(key...)` adds keys.
export function checkWrite({ tool, input, cwd, root, data, envValues, transcriptPath, turn, refused }) {
  const file = input.file_path || input.notebook_path;
  if (!file) return { out: null };
  const abs = path.resolve(cwd || root, file);

  if (data && (abs === data || abs.startsWith(path.resolve(data) + path.sep))) {
    return { out: deny(P + 'this folder is the plugin\'s own store. Use nsit (nsit help) instead of editing it.') };
  }

  const automem = isAutoMemory(abs, transcriptPath);
  const r = automem ? null : relPath(root, abs);
  const edit = tool === 'NotebookEdit' ? null : afterEdit(tool, input, abs);
  const kind = automem ? 'automem' : r == null ? (outsideKnowledge(abs, transcriptPath) ? 'knowledge' : 'outside') : classify(r, edit ? edit.after : null);
  if (kind === 'env' || kind === 'outside') return { out: null };

  const label = r || path.basename(abs);
  if (kind !== 'other' && findSecrets(r || path.basename(abs), { envValues }).length) {
    return { out: deny(`${P}the file's name holds what looks like a secret, so nothing was written. Name the file after what it is about.`) };
  }
  const added = edit ? addedLines(edit.before, edit.after) : newText(tool, input).split('\n').map((l) => l.trim()).filter(Boolean);
  // What the secret check reads: every new line, headings, fences and frontmatter included.
  const fresh = edit ? rawAdded(edit.before, edit.after).join('\n') : newText(tool, input);

  // 1. Secret. Firm when the value has provenance (it is in .env, has a known key shape, or sits
  // under a secret name); refused once when it only looks random (a hash can be legitimate).
  const onceKey = (what) => `x:${what}:${shortHash(label + '\0' + fresh, 12)}`;
  const secretOnce = (what, why) => (refused.includes(onceKey(what)) ? null : { out: deny(why), keys: [onceKey(what)] });
  const ENV_LINE = `Read it from the environment instead (name the variable).`;
  if (kind === 'other') {
    const firmEnv = envValues.filter((e) => typeof e === 'string' || e.firm);
    if (findSecrets(fresh, { envValues: firmEnv, envOnly: true }).length) {
      return { out: deny(`${P}the new text holds a value from the project's .env file, so nothing was written to ${label}. ${ENV_LINE}`) };
    }
    if (findSecrets(fresh, { scope: 'code', kinds: ['shape'] }).length) {
      return { out: deny(`${P}the new text holds a key or token (a known key format), so nothing was written to ${label}. ${ENV_LINE}`) };
    }
    const soft = envValues.filter((e) => typeof e !== 'string' && e.strong && !e.firm);
    if ((soft.length && findSecrets(fresh, { envValues: soft, envOnly: true }).length) || findSecrets(fresh, { scope: 'code', kinds: ['assignment'] }).length) {
      return secretOnce('code', `${P}the new text holds what looks like a secret (a value from .env, or a credential under a secret name), so nothing was written to ${label}. ${ENV_LINE} If it isn't a secret (a test fixture, a placeholder), make the same edit again and it will go through.`) || { out: null };
    }
    return { out: null };
  }
  const why = `${P}the new text holds what looks like a secret (a key, token or .env value), so nothing was written to ${label}. Write it again without the value; name the variable instead.`;
  if (findSecrets(fresh, { envValues, kinds: ['env', 'shape', 'assignment'] }).length) return { out: deny(why) };
  if (findSecrets(fresh, { envValues, kinds: ['random'] }).length) {
    const res = secretOnce('random', `${why} If it is not a secret (a hash, an id), make the same edit again and it will go through.`);
    if (res) return res;
  }
  if (kind === 'knowledge' || !edit || !added.length) return { out: null };

  const p = turn.p || 'none';
  const once = (check, why) => {
    const keys = [`t:${p}:${check}:${shortHash(label, 8)}`, ...added.map((l) => `x:${check}:${shortHash(norm(l))}`)];
    if (keys.some((k) => refused.includes(k))) return null;
    return { out: deny(why), keys };
  };

  // 7. Auto memory: a remark about the project belongs in the project's files.
  if (kind === 'automem') {
    if (path.basename(abs) === 'MEMORY.md') return { out: null }; // the index of what already went through
    if (turn.recorded_project) {
      return { out: deny(`${P}this was already recorded in this turn (in the project's files). A copy in auto memory would drift from it. If this note is personal and not about the project, say so and leave it out.`) };
    }
    if (turn.cue === 'strong') {
      return once('automem', `${P}a remark about the project goes in the project's own files, where the team gets it and it can be replaced or ended later (never-say-it-twice:remember skill). A copy in auto memory would drift from it. If this note is personal and not about the project, write it again and it will go through.`) || { out: null };
    }
    return { out: null };
  }

  // A whole file being written (an /init, a rewrite) is not a rule being recorded: no wrong-home checks.
  if (added.length > MAX_RULE_LINES) return { out: null };

  // The wrong-home checks, each asked once; whatever trips is said in one refusal, not one per retry.
  const found = [];
  const ask = (check, why) => {
    const keys = [`t:${p}:${check}:${shortHash(label, 8)}`, ...added.map((l) => `x:${check}:${shortHash(norm(l))}`)];
    if (!keys.some((k) => refused.includes(k))) found.push({ why, keys });
  };

  // A line `nsit place` printed for this file in this turn already passed the wrong-home checks.
  const placed = turn.placed_line && added.some((l) => shortHash(norm(l)) === turn.placed_line);

  if (!placed) {
    // 2. Temporary.
    const t = added.map((l) => matched(TEMP, l)).find(Boolean);
    if (t) ask('temp', `It reads as temporary ("${t}"); in ${label} it would stay in force after it ends. Record it with nsit remember --kind hold --until '<condition>' … so it ends by itself.`);
    if (kind === 'always') {
      // 3. One kind of task or one moment.
      const m = added.map((l) => matched(MOMENT, l) || matched(TASK, l)).find(Boolean);
      if (m) ask('task', `It is tied to one kind of task or one moment ("${m}"), and ${label} is loaded into every session. Record it with nsit remember --kind task --task '<the kind of task>' … or --kind moment --before '<command>' … so it comes up only then.`);
      // 4. One folder.
      for (const l of added) {
        if (/`[^`]*\s[^`]*`/.test(l)) continue; // a line about a command stays project-wide
        const dir = folderOf(root, l);
        if (!dir) continue;
        const target = ruleFileFor(root, `${dir}/**`).file;
        ask('folder', `It is about one folder (${dir}/), and ${label} is loaded into every session. Put it in ${target} with paths: "${dir}/**" so it loads only when files there are read; nsit place --where ${dir} prints the exact file.`);
        break;
      }
    }
  }

  // 5. Provenance: a recorded rule carries who, the date and the reason.
  if (turn.cue && turn.cue !== 'none' && added.some((l) => /^[-*]\s/.test(l) && !/\b\d{4}-\d{2}-\d{2}\b/.test(l))) {
    ask('prov', 'It has no name and date. A recorded rule carries who said it, the absolute date and the reason, so a later session can answer "why"; nsit place prints the exact line (it turns "yesterday" into a date).');
  }

  // 6. Near-duplicate: two versions of one rule. Line numbers are the file's as it is on disk.
  const addedSet = new Set(added);
  const others = [
    ...stripFrontmatterWithOffset(edit.before).lines
      .filter(({ line }) => line.trim() && !/^\s*#/.test(line) && !addedSet.has(line.trim()))
      .map(({ n, line }) => ({ file: label, line: n, text: line })),
    ...otherLines(root, label),
  ];
  // A line nsit place printed may sit next to a hand-written line on the same topic: place keeps a
  // person's line as it is and adds the new one after it, rather than put a name and date on it.
  const twin = (() => { for (const l of added) for (const o of others) if (sameTopic(l, o.text) && !(placed && !PROV.test(o.text))) return o; return null; })();
  if (twin) ask('dup', `It would leave two versions of one rule: ${twin.file}, line ${twin.line}, and the new line. Replace that line instead (one Edit whose old_string is the old line), or delete it in the same turn.`);

  if (!found.length) return { out: null };
  const body = found.length === 1 ? found[0].why : found.map((f) => `- ${f.why}`).join('\n');
  return {
    out: deny(`${P}nothing was written to ${label} yet. ${found.length === 1 ? '' : 'Before this goes in:\n'}${body}\nIf it is right as it is, make the same edit again and it will go through.`),
    keys: found.flatMap((f) => f.keys),
  };
  return { out: null };
}

// Bash commands that write into instruction files, .claude/ or auto memory: the command text itself
// is what lands there, so a secret in it is refused before it runs.
export const WRITES_KNOWLEDGE = /(?:>>?|\btee\b(?:\s+-a)?|\bsed\s+-i\S*|\bcp\b|\bmv\b|\bcat\s*<<)[^|;&]*(?:CLAUDE(?:\.local)?\.md|AGENTS\.md|\.claude\/|\/memory\/[^/\s]+\.md)/;

export function checkBash({ command, envValues, data }) {
  const c = String(command || '');
  if (data && c.includes(data) && /(?:>>?|\btee\b|\brm\b|\bmv\b|\bcp\b|\bsed\s+-i|\btouch\b|\bmkdir\b)/.test(c)) {
    return deny(P + 'this folder is the plugin\'s own store. Use nsit (nsit help) instead of changing it.');
  }
  if (WRITES_KNOWLEDGE.test(c) && findSecrets(c, { envValues }).length) {
    return deny(`${P}this command would write what looks like a secret (a key, token or .env value) into an instruction file or memory. Run it again without the value; name the variable instead.`);
  }
  return null;
}

// nsit commands Claude runs to record: approved without a prompt (no pipes, redirects or substitutions).
export const NSIT_SAFE = /^\s*nsit\s+(?:place|remember|end|list|status|help|move|team)\b[^;&|`$<>\n]*$/;

