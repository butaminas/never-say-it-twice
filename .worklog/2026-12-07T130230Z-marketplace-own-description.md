**Their words:**

Yes, add it with a short summary of what we made.

**What I did:**

- A helper agent read Claude Code's marketplace docs. It reported that `description` is a top-level field, with `metadata.description` as an alternate location.
- I added a top-level `description` to `.claude-plugin/marketplace.json`: a short summary of the plugin (decisions kept with who, when and why; rules that end; lessons from failures; blocks; no secrets; solo or team).
- `claude plugin validate .` now passes with no warnings, and `./check` says all good.

**Files changed:** .claude-plugin/marketplace.json

**Where it stands:** Done and pushed.
