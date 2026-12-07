// What the person actually said in this session, to check a recorded reason against: a reason they
// never gave is worse than none ("why?" would get a guess back as their reason). Reads Claude Code's
// own transcript of this session (path from the session start), the person's messages only, in
// memory; nothing is kept.
import fs from 'node:fs';
import { tokens } from './text.js';

const TAIL = 16 * 1024 * 1024; // the last 16 MB: a long session with large tool output still keeps its earlier messages
// Words that add no claim of their own to a reason ("not merged yet").
const FILLER = new Set('yet still anymore already again really actually because since though otherwise first later soon'.split(' ').map((w) => (w.length > 5 ? w.slice(0, 5) : w)));

// The words (as text.js tokens) of the person's messages, or null when the transcript can't be read.
export function heardWords(transcriptPath) {
  if (!transcriptPath) return null;
  let text;
  try {
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const len = Math.min(size, TAIL);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      text = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return null; }
  const out = new Set();
  let seen = 0;
  for (const line of text.split('\n')) {
    if (!line.includes('"user"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'user' || e.isMeta || e.isSidechain || e.isCompactSummary || e.message?.role !== 'user') continue;
    const c = e.message.content;
    const parts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((p) => p && p.type === 'text').map((p) => p.text) : [];
    for (const p of parts) {
      // Not what the person typed: command output and reminders Claude Code puts in a user turn.
      if (/^\s*<(?:command-|local-command-|system-reminder|bash-)/.test(p)) continue;
      seen++;
      for (const t of tokens(p)) out.add(t);
    }
  }
  return seen ? out : null;
}

// The words of a reason the person never said. Empty when it is theirs (or can't be checked).
export function unsaidWords(why, transcriptPath) {
  if (!why || /^(?:none|-|n\/a|no reason)$/i.test(String(why).trim())) return [];
  const heard = heardWords(transcriptPath);
  if (!heard) return [];
  const words = [...tokens(why)].filter((w) => !FILLER.has(w));
  // Same word in another form counts as said: "data" / "database", "wipes" / "wiped".
  const stems = new Set([...heard].map((w) => w.slice(0, 4)));
  const missing = words.filter((w) => !heard.has(w) && !stems.has(w.slice(0, 4)));
  // One new word in a long reason is a paraphrase; a fifth or more is a reason of Claude's own.
  return missing.length && missing.length / Math.max(1, words.length) >= 0.2 ? missing : [];
}

export const unsaidRefusal = (cmd, why) => `${cmd}: the person didn't give this reason in this conversation ("${why}"). Record only a reason they actually said, in their words; if they gave none, use --why none. Don't infer one: a guess stored as their reason is worse than none.`;
