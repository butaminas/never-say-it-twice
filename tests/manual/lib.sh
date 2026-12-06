# Shared by the manual-test helpers. Finds the plugin's store for a project folder, in every Claude
# Code config folder on this machine (~/.claude*, $CLAUDE_CONFIG_DIR), installed or --plugin-dir.
real() { (cd "$1" && pwd -P); }
data_dirs() {
  local d
  for d in "$HOME"/.claude*/plugins/data/never-say-it-twice* ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"/plugins/data/never-say-it-twice*}; do
    if [ -d "$d" ]; then echo "$d"; fi
  done | sort -u
}
stores_for() { # the store folders whose project.json names this root
  local root f d; root=$(real "$1")
  data_dirs | while read -r d; do
    for f in "$d"/projects/*/project.json; do
      if [ -f "$f" ] && grep -qF "\"root\": \"$root\"" "$f"; then dirname "$f"; fi
    done
  done
  return 0
}
