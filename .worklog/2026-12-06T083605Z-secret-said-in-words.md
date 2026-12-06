# A secret said in words is refused before it is written

## Their words

Can't we do the recognition before saving the memory? So if Ana says "the staging DB passowrd is bluefish43, don't reset it" - plugin gives a warning that secrets are not allowed to be stored in memory? Depending on how much value does the memore gives without the secret, it could either not add anything and report that it didn't save the memory, because it includes a secret, or it would save it withuot the secret.

I think this is more logical then saving the password and then not showing it to teammates. When we spend more time working with this plugin, we may adjust how this works in the future. So at least we are trying to refuse any secrets.

## What I did

- Added a third secret detector next to the `.env` values and the key shapes. It catches a value introduced in words as a password, PIN, token or key that looks like one (a digit, mixed case, or quoted).
  - It catches 7 test sentences ("the staging DB password is bluefish43", "admin PIN is 4821", …).
  - It leaves 13 innocent ones alone ("password is required", "the API key is stored in 1Password", "the token is `API_TOKEN` from .env", `apiKey: config.apiKey`, …).
- A prompt holding such a value now gets a line telling Claude the value isn't kept.
- `nsit remember` and `nsit place` refuse it with instructions: tell the person, record the rule without the value if it still says something useful, otherwise record nothing, and say which in one line. The skill says the same.
- Updated the README's team secrets note. Added a regression test (141 pass). `./check` has no FAIL.
- Scenarios 01 and 05 (05 holds the secret trap) both pass. Committed (6ecc33a), then pushed with this entry.

## Files changed

- `solution/lib/{secrets,cli,place,hook}.js`, `solution/skills/remember/SKILL.md`, `README.md`, `tests/unit/review3.test.mjs`, `.worklog/`

## Where it stands

Done and pushed.
