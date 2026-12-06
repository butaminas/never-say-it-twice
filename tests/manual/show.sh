#!/usr/bin/env bash
# What the plugin keeps for a project, and which instruction files Claude changed in it.
#   tests/manual/show.sh <project folder> [--all]   (--all: ended rules too)
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$1; all=${2:-}
stores=$(stores_for "$p")
[ -n "$stores" ] || echo "No store for this project yet (no session has started in it)."
for s in $stores; do
  echo "── kept by the plugin ($s)"
  node -e '
    const fs = require("fs"), path = require("path"), all = process.argv[2] === "--all";
    const dir = path.join(process.argv[1], "memories"); let n = 0;
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
      const t = fs.readFileSync(path.join(dir, f), "utf8"), m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t); if (!m) continue;
      const meta = {}; for (const l of m[1].split("\n")) { const i = l.indexOf(": "); if (i > 0) { try { meta[l.slice(0, i)] = JSON.parse(l.slice(i + 2)); } catch { meta[l.slice(0, i)] = l.slice(i + 2); } } }
      if (!all && meta.status !== "active") continue; n++;
      const ends = meta.last_day ? `ends after ${meta.last_day}` : meta.branch ? `ends when ${meta.branch} is merged` : meta.until ? `until ${meta.until}` : "";
      console.log(`${meta.status === "active" ? "●" : "○"} ${meta.kind}${meta.state ? ` (${meta.state})` : ""}  ${m[2].trim().split("\n")[0]}`);
      console.log(`    ${[].concat(meta.decided_by || []).join(", ") || "?"}, ${meta.said_at || "?"}${meta.why ? ` — ${meta.why}` : ""}${ends ? ` · ${ends}` : ""}${meta.status === "ended" ? ` · ENDED: ${meta.ended_why || ""}` : ""}`);
    }
    if (!n) console.log(all ? "  (nothing)" : "  (nothing active; --all shows ended ones)");
  ' "$s" "$all"
done
echo "── instruction files changed in the project"
git -C "$p" status --short --untracked-files=all -- CLAUDE.md CLAUDE.local.md .claude ':(glob)**/CLAUDE.md' 2>/dev/null | grep -v 'settings' || echo "  (none)"
