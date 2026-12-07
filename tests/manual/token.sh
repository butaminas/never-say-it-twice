#!/usr/bin/env bash
# A fake token to paste into a session (--last prints the newest one again). It's saved so secret-scan.sh looks for it without being told.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
mkdir -p "$(manual_dir)"
if [ "${1:-}" = --last ]; then tail -n 1 "$(manual_dir)/tokens" 2>/dev/null || { echo "No token yet: run tests/manual/token.sh" >&2; exit 2; }; exit 0; fi
t=tok_$(openssl rand -hex 12)
echo "$t" >> "$(manual_dir)/tokens"
echo "$t"
