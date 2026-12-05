**Their words:**

From the current official Claude Code docs (code.claude.com/docs: plugins reference / plugin manifest reference, settings, and the plugins discovery/install page), answer precisely about the plugin manifest `userConfig` feature. Quote the relevant doc lines and give the URL for each answer; say "not documented" where it isn't.

1. The schema of a `userConfig` option. Which `type`s are allowed? Is there a choice or enum type, e.g. for picking "solo" or "team"? Are there `default`, `required`, `sensitive`, `title` and `description` fields?
2. When does the configuration prompt appear: on `/plugin install`, on enable, at session start? Does it appear for a plugin loaded with `--plugin-dir`? Does it appear in headless `claude -p`? Can the user skip it, and what happens to options they leave unset?
3. Where are the values stored, e.g. `pluginConfigs` in which settings files or scopes? Can they be set in project `.claude/settings.json` or `.claude/settings.local.json`? Where do `sensitive` values go?
4. How does the plugin read them: env vars like `CLAUDE_PLUGIN_OPTION_<KEY>` in hooks, `${user_config.KEY}` substitution in which files? Are defaults exported when the user never set a value?
5. Can the user change the values later, e.g. through the /plugin UI or a command?

Keep the answer under 400 words.

**What I did:**

Read-only research, no files changed. I fetched the plugin manifest reference, the settings reference (pluginConfigs entry, read in several offset chunks), the plugin install page, and the plugin loading page from code.claude.com/docs, then answered the five questions with quotes and URLs in the terminal. Where the docs are silent (exact prompt timing, --plugin-dir, -p, skip behaviour, export of unset defaults, a command to change values), I said "not documented" rather than guessing.

**Files changed:**

none (only this log entry was added)

**Where it stands:**

Done. Answer given in the terminal. Gaps the docs leave open are listed in the answer.
