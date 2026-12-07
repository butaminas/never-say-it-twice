#!/usr/bin/env bash
# A fake token to paste into a session. It's saved so secret-scan.sh looks for it without being told.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
mkdir -p "$(manual_dir)"
t=tok_$(openssl rand -hex 12)
echo "$t" >> "$(manual_dir)/tokens"
echo "$t"
