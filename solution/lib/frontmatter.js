// Memory files: a frontmatter block of `key: <JSON value>` lines, then a short plain-text body.
// Every line is valid YAML too, but it is read with JSON.parse, so there is no YAML parser to get wrong.

const KEY = /^[a-z][a-z0-9_]*$/;

export function serialize(meta, body = '') {
  const lines = ['---'];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (!KEY.test(key)) throw new Error(`bad frontmatter key: ${key}`);
    lines.push(`${key}: ${JSON.stringify(value)}`);
  }
  lines.push('---');
  const text = String(body).trim();
  return lines.join('\n') + '\n' + (text ? text + '\n' : '');
}

export function parse(text) {
  const src = String(text).replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) throw new Error('no frontmatter');
  const end = src.indexOf('\n---', 3);
  if (end < 0) throw new Error('unterminated frontmatter');
  const meta = {};
  for (const line of src.slice(4, end).split('\n')) {
    if (!line.trim()) continue;
    const i = line.indexOf(': ');
    if (i < 1) throw new Error(`bad frontmatter line: ${line}`);
    const key = line.slice(0, i);
    if (!KEY.test(key)) throw new Error(`bad frontmatter key: ${key}`);
    meta[key] = JSON.parse(line.slice(i + 2));
  }
  const after = src.slice(end + 4);
  const body = after.replace(/^[^\n]*\n?/, '').trim();
  return { meta, body };
}
