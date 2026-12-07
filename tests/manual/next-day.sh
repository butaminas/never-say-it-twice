#!/usr/bin/env bash
# Pretend it's tomorrow (or N days later) for one project: every date the plugin kept for it moves
# back N days, so "just for today" and "until Friday" can be checked without waiting.
# Solo memories only (a team's shared rules are left alone). Run it between sessions.
#   tests/manual/next-day.sh koel [days, default 1]
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2; days=${2:-1}
stores=$(stores_for "$p")
[ -n "$stores" ] || { echo "No store for this project yet." >&2; exit 1; }
for s in $stores; do
  node -e '
    const fs = require("fs"), path = require("path"), days = +process.argv[2];
    const dir = path.join(process.argv[1], "memories"); let n = 0;
    const back = (d) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() - days); return t.toISOString().slice(0, 10); };
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const file = path.join(dir, f), t = fs.readFileSync(file, "utf8");
      const u = t.replace(/\b(\d{4}-\d{2}-\d{2})(?=T|"|\b)/g, (d) => back(d));
      if (u !== t) { fs.writeFileSync(file, u); n++; }
    }
    console.log(`Moved ${n} memory file(s) back ${days} day(s). Start a fresh session.`);
  ' "$s" "$days"
done
