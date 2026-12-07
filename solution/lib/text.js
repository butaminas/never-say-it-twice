// Plain-text heuristics, no model: does a message carry something meant to last (a cue), are two rule
// lines on the same topic, and does a line belong somewhere other than an always-loaded file?
//
// They only decide *when to remind* Claude and *when to ask it to reconsider*. Claude does the
// understanding. A miss costs a reminder; a false alarm costs one extra turn, so the strong cues are
// kept narrow and every refusal can be overridden by repeating the edit.

// --- cues in the person's message ----------------------------------------------------------------

// Prohibitions and holds: "don't touch X until Y", "just for today: leave X alone".
const HOLD_VERB = /\b(?:do(?:n'?t| not) (?:touch|change|edit|modify|update|bump|upgrade|commit|merge|deploy|push)|hold off|leave\b[^.!?]{0,60}\balone|stay (?:away|out) (?:from|of)|keep (?:out of|away from|your hands off)|hands off|(?:is|are|stays?) frozen|freeze)\b/i;
const HOLD_LIMIT = /\b(?:until|till|unless|while)\b|\b(?:just |only )?for (?:today|tonight|now|the (?:day|week|moment|time being)|this (?:week|sprint|release))\b|\b(?:today|tonight|this week) only\b/i;

export const STRONG = [
  /\bfrom (?:now|here|today|this point) on(?:wards?)?\b|\bgoing forward\b|\bhenceforth\b/i,
  /(?:^|[.;:,]\s*)in (?:the )?future\b(?! (?:versions?|releases?|work|iterations?|PRs?))|\bin (?:the )?future[,:]/i,
  /\b(?:we|i|they|[A-Z][\w-]+ and (?:i|me))(?:\s+have|'ve)?(?:\s+just|\s+all|\s+finally)?\s+(?:agreed|decided|settled on)\b/i,
  /\b(?:it(?:'s| is| was| has been)|was|been) (?:agreed|decided|settled)\b/i,
  /\bwhenever\b(?! (?:you(?:'re| are) ready|possible|you can|convenient))|\b(?:every|each) time\b/i,
  /(?:^|[.;:,]\s*|\b(?:and|so|thing)\s+)for (?:every|each) [\w-]+(?: [\w-]+)?\s*[:,]/i,
  /\b(?:every|each|any new|all new) (?:[\w-]+ ){1,4}?(?:must|needs?|gets?|has to|have to|should|requires?|comes? with|goes? through)\b/i,
  /(?:^|[.!?;:]\s+|\b(?:please|we|you|and|but|so|says?|said)\s+)(?:to )?(?:always|never)\b(?! mind\b)/i,
  /\bwe (?:no longer|only ever|always|never)\b/i,
  /\byou (?:missed|forgot|skipped|ignored|keep (?:doing|forgetting|breaking|adding|using))\b/i,
  /\b(?:i|we) (?:already )?(?:told|asked) you\b|\bnot again\b|\bhow many times\b|\bstop (?:doing|using|adding|running|touching|writing)\b/i,
  /\bremember(?: that|:)|\bfor the record\b|\bmake a note\b|\bfor future reference\b|\bone more thing for\b/i,
  // A rule for a while, not only for this task: "just for today I keep commits to one file".
  /\b(?:just|only) for (?:today|tonight|this week|the rest of the (?:day|week))\b|\b(?:today|tonight|this week) only\b/i,
];

export const SOFT = [
  /\b(?:like|as) i (?:said|mentioned|told you)\b|\bi already (?:said|told)\b/i,
  /\b[A-Z][a-zāēīūčšžģķļņ]+ (?:said|says|mentioned|wants|asked|decided|insists|prefers|needs)\b/,
  /\b(?:must(?: not|n't)?|have to|has to|not allowed|forbidden|no more|no new)\b/i,
  /\b(?:convention|policy|rule|standard|guideline)s?\b/i,
  /\b(?:oh,? and|by the way|btw|fyi|heads[- ]up|one more thing|unrelated)\b/i,
  /\b(?:in|around) here\b|\b(?:in|for|on) this (?:repo|repository|project|codebase)\b/i,
  /\bwe (?:don't|do not|usually|prefer)\b|\bany ?time\b/i,
  /\bnote that\b|\bkeep in mind\b|\bbear in mind\b/i,
];

export function sentences(prompt) {
  return String(prompt).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

// A question, also one without its "?": "Explain why we never use axios." asks; it records nothing.
const ASKS = /^\s*(?:why|how come|who (?:decided|said|agreed)|what(?:'s| is| was| did| do| does| are)\b|(?:do|did|does|have|are|is) (?:we|you|they|i)\b|(?:can|could|would) you (?:explain|tell|remind|show|check)|explain (?:why|how|what)|tell me (?:why|what|how|who)|remind me\b|show me\b)/i;
const isQuestion = (s) => /\?\s*$/.test(s) || ASKS.test(s);

// 'strong' | 'soft' | 'none'. Questions record nothing; a bare "don't" (a task instruction) matches
// nothing; a prohibition only counts with a limit ("until", "for today") or as a soft cue.
export function cue(prompt) {
  let level = 'none';
  for (const s of sentences(prompt)) {
    if (isQuestion(s)) continue;
    if (STRONG.some((re) => re.test(s))) return 'strong';
    if (HOLD_VERB.test(s)) { if (HOLD_LIMIT.test(s)) return 'strong'; level = 'soft'; continue; }
    if (SOFT.some((re) => re.test(s))) level = 'soft';
  }
  return level;
}

// The non-question sentences of a prompt (for matching against recorded lines).
export function statements(prompt) { return sentences(prompt).filter((s) => !isQuestion(s)); }

// Does the prompt ask why something is done a certain way?
export const WHY = /^\s*(?:why\b|how come\b|who decided\b|what(?:'s| is) the reason\b)/i;

// --- topics ---------------------------------------------------------------------------------------

export const STOP = new Set(('a an the and or but if then else of to in on at by for from with without into over under as is are was were be been being it its this that these those there here we you i they he she them our your my me us not no do does did done dont can could should would will shall may might must have has had having just only also very more most some any all each every one two so than too out up down off about like e g eg etc via per use uses used using make makes made add adds added new get gets when where what which who why how yes ok please thanks now here').split(' '));

const TOKEN_MEMO = new Map(); // one hook compares the same lines many times; the sets are never changed
export function tokens(text) {
  const key = String(text);
  const hit = TOKEN_MEMO.get(key);
  if (hit) return hit;
  if (TOKEN_MEMO.size > 5000) TOKEN_MEMO.clear();
  const out = new Set();
  TOKEN_MEMO.set(key, out);
  for (const w of String(text).toLowerCase().replace(/[`'’]/g, '').split(/[^a-z0-9]+/)) {
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    out.add(w.length > 5 ? w.slice(0, 5) : w.replace(/s$/, ''));
  }
  return out;
}

export function overlap(a, b) {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return { shared: n, ratio: n / Math.max(1, Math.min(a.size, b.size)) };
}

// A line the plugin wrote: "- <rule> — <who>, <YYYY-MM-DD>[: <why>]".
export const PROV = / — ([^—]{2,80}?), (\d{4}-\d{2}-\d{2})(?:: (.+))?$/;
export const rulePart = (line) => String(line).replace(/^\s*(?:[-*]|\d+\.)\s+/, '').replace(PROV, '').trim();

// At least three shared words, covering most of the shorter line and half of the longer one (so a
// short line like "run the tests with npm test" doesn't match every longer line about tests).
export function sameTopic(a, b) {
  const ta = tokens(rulePart(a)), tb = tokens(rulePart(b));
  const o = overlap(ta, tb);
  return o.shared >= 3 && o.ratio >= 0.6 && o.shared / Math.max(ta.size, tb.size) >= 0.5;
}
export function topicScore(a, b) { return overlap(tokens(rulePart(a)), tokens(rulePart(b))); }

// Does a sentence of the person's message touch a recorded line?
export function touches(sentence, line) {
  const o = overlap(tokens(sentence), tokens(rulePart(line)));
  return o.shared >= 2 && o.ratio >= 0.4;
}

// --- lines that belong elsewhere -------------------------------------------------------------------

// Temporary: it will end, so a line in a project file (which never ends) is the wrong home.
const TEMP_WORDS = /\bfor (?:now|today|tonight|this (?:week|sprint|release|iteration)|the (?:moment|time being))\b|\btemporar(?:y|ily)\b|\b(?:today|tomorrow|this week) only\b|\bfor the next \w+/i;
// A line that ends: plainly temporary ("for today"), or hands-off with a condition ("don't touch
// footer/ until the branch is merged"). A bare "until" doesn't count: "No new axios calls until the
// dependency audit; use fetch" is a convention with a reason, and refusing it would push a lasting
// decision into a hold.
export const TEMP = { test: (s) => TEMP_WORDS.test(s) || (HOLD_VERB.test(s) && /\b(?:until|till)\b/i.test(s)),
  exec: (s) => TEMP_WORDS.exec(s) || (HOLD_VERB.test(s) ? /\b(?:until|till)\b/i.exec(s) : null) };
// One moment: "before every commit", "after a deploy".
// Only moments a command marks, which the plugin can catch (not 'before merging': that happens on a server).
export const MOMENT = /\b(?:before|after|prior to)\s+(?:(?:any|every|each|a|an|the|you|we)\s+)?(?:commit|push|deploy|releas|tag|publish)\w*/i;
// One kind of task: "for every release", "when cutting a version".
export const TASK = /\b(?:for|on|with|in) (?:every|each|any) (?:release|deploy\w*|hotfix|migration|pull request|pr|merge|tag|version bump)\b|\b(?:when(?:ever)?|every time|each time) (?:(?:you|we|i|someone) )?(?:cut|releas|deploy|publish|ship|tag)\w*/i;

// A line reduced to its words, for hashing (refuse-once keys, "is this the line nsit place printed").
export const normLine = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function matched(re, text) { const m = re.exec(text); return m ? m[0] : null; }
