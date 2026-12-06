# Question: how a teammate's rule can hold my .env value

## Their words

"a teammate's rule might contain a value that is also in your own .env" - how is this possible if we explicitly disallow envs to be saved in memory?

## What I did

- Explained that the filter runs on the machine that records the rule, against that machine's own `.env`. A value that is only in a teammate's `.env`, and doesn't look like a key, passes the recorder's filter. Key-shaped values are caught everywhere.
- Recommended flagging it when the plugin finds one of your `.env` values in a pulled teammate rule. No code changed.

## Files changed

none

## Where it stands

Answered. The recommended alert is not built.
