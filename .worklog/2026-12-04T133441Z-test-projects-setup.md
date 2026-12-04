**Their words:**

> Good. Now I want you to find and propose 3-4 projects (different stacks) that we can use as test projects during development of this plugin. These projects should be able to run locally without Docker or external services (SQLLite is fine), tests finish in a few minutes, preferably mid-sized, permissive license and active in the last year to increase our chance for not needing to debug dependency failures.
> Add a one-line explainer for why it's a good pick.
> Once I choose the candidates, clone them into `../test-projects/` directory, install/configure them and ensure that they are fully functional (everything install without errors, tests and dev server works).
> If something fails and you can't resolve it quickly - switch and look for another project.

> It's taking too long, how many projects have you prepared already? I see a lot of failures and trying to make uptime-kuma work.

> Make sure to clean up the dropped projects

(They also picked four projects in a question I asked: Uptime Kuma, healthchecks, memos, koel.)

**What I did:**

- I checked licence, recent activity and database needs on GitHub. I rejected once-campfire (needs Redis) and proposed four projects. They chose all four, and I cloned them into `../test-projects/`.
- healthchecks (Django): I installed it into a Python 3.13 venv with uv and ran the migrations. All 1796 tests pass in about 3s. The dev server answers on localhost.
- koel (Laravel + Vue): I switched `.env` to SQLite and ran `koel:init`. The frontend build was broken upstream by a Dependabot bump (#3137), so I aligned the vite-plus core alias to 1.5.1. Port 8080 is taken by an OrbStack container, so I moved Reverb to 8081. 2677 PHP tests and 2411 JS tests pass. `composer dev` serves the app, and the default admin login returns 200.
- Uptime Kuma (Node + Vue): By default its backend tests started Docker containers through testcontainers. I stopped that run, removed only the labelled testcontainers, and reran with `SKIP_TESTCONTAINER=1 HEADLESS_TEST=1` after `npm run build`. 612 of 614 tests pass, with 1 skipped. The one failure happens because WebStorm listens on port 50055; on a free port it passes (I tried that and reverted it). The server serves the built UI on port 3001.
- memos (Go + React): Its Go tests also started MySQL testcontainers, which I removed. With `DRIVER=sqlite SKIP_CONTAINER_TESTS=1` all 50 Go packages pass. One frontend test fails every time here but passes on upstream CI. It isn't Node 24 vs 26 (I installed Node 24 to check), timezone, or the lockfile. I dropped memos, deleted its clone, and uninstalled Node 24, which leaves the nvm default at 26.
- gotify (Go + React), as the replacement: I cloned it and built the UI. The Go tests pass except `TestWithWd`, which relies on Linux behaviour when the working directory is deleted. In the UI tests, 155 of 156 pass. One OIDC test times out every time, and I haven't found the cause.
- I stopped every dev server I started. I left your own processes alone: the ant-ee containers, the ant-os Vite server, OrbStack and WebStorm.

**Files changed:** none in this repo. In `../test-projects/koel`: `.env` (not tracked), `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `public/sw.js` (build output). Clones: `../test-projects/{healthchecks,koel,uptime-kuma,gotify}`. I deleted `../test-projects/memos`.

**Where it stands:** Not finished. healthchecks, koel and Uptime Kuma work. Waiting for them to decide on gotify: keep it with its two known failing tests, or drop the Go stack.
