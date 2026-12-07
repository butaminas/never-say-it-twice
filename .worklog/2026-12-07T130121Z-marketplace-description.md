**Their words:**

The plugin entry in .claude-plugin/marketplace.json still has the placeholder description from the starter kit. That's what people see in /plugin when they add the marketplace. Replace it with the description from solution/.claude-plugin/plugin.json so the two match.

**What I did:**

- I replaced the placeholder description of the plugin entry in `.claude-plugin/marketplace.json` with the description from `solution/.claude-plugin/plugin.json`, and checked with jq that the two are now the same.
- I ran `claude plugin validate .`: it passed, with one warning that the marketplace itself (not the plugin entry) has no description. I left that as it is.
- `./check` says all good.

**Files changed:** .claude-plugin/marketplace.json

**Where it stands:** Done and pushed.
