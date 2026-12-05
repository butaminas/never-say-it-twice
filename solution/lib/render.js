// How a memory is shown: who said it and when, in words, always with the absolute date.

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayNumber(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

export function relativeDay(ymd, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return ymd || '';
  const diff = dayNumber(localDate(now)) - dayNumber(ymd);
  if (diff === 0) return 'today';
  if (diff === 1) return 'yesterday';
  if (diff > 1 && diff < 7) return `${diff} days ago`;
  if (diff === -1) return 'tomorrow';
  return '';
}

// "Ana, yesterday (2026-12-04)" / "you, today (2026-12-05)" / "Ana and Ben, 2026-11-20"
export function attribution(meta, { now = new Date(), me = null } = {}) {
  const names = (meta.decided_by && meta.decided_by.length ? meta.decided_by : [meta.recorded_by || 'someone'])
    .map((n) => (me && n === me ? 'you' : n));
  const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  const when = meta.said_at || (meta.recorded_at || '').slice(0, 10);
  const rel = relativeDay(when, now);
  let out = rel ? `${who}, ${rel} (${when})` : `${who}, ${when}`;
  if (meta.recorded_by && meta.decided_by && meta.decided_by.length && !meta.decided_by.includes(meta.recorded_by)) {
    out += `, recorded by ${me && meta.recorded_by === me ? 'you' : meta.recorded_by}`;
  }
  return out;
}

// Resolve "today", "yesterday", "N days ago", or an ISO date to YYYY-MM-DD (local time).
export function resolveDay(word, now = new Date()) {
  const w = String(word || 'today').trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return w;
  const back = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return localDate(d); };
  if (w === 'today' || w === 'now') return back(0);
  if (w === 'yesterday') return back(1);
  const m = w.match(/^(\d+)\s+days?\s+ago$/);
  if (m) return back(Number(m[1]));
  return null;
}
