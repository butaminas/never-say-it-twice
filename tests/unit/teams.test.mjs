// Several teams on one machine: each team repo's team.json says which projects it covers (a repo, or
// a pattern such as host/owner/*); a project uses the team that lists it most exactly; a project no
// team lists works as in solo mode and sends nothing anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { project, session, denied, ctxOf, git } from './flow.mjs';
import { tmpdir } from './helpers.mjs';
import { teamConfig, fit } from '../../solution/lib/team.js';

// A bare team repo whose team.json already lists `repos`.
function teamRepo(repos) {
  const bare = path.join(tmpdir(), 'team.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const work = tmpdir();
  execFileSync('git', ['clone', '-q', bare, work]);
  fs.writeFileSync(path.join(work, 'team.json'), JSON.stringify({ version: 1, repos }, null, 2));
  execFileSync('git', ['add', 'team.json'], { cwd: work });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-qm', 'team'], { cwd: work });
  execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: work });
  return bare;
}

function memoriesIn(bare) {
  const out = path.join(tmpdir(), 'look');
  execFileSync('git', ['clone', '-q', bare, out]);
  const dir = path.join(out, 'memories');
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
}

function at(origin) {
  const root = project();
  git(root, 'remote', 'add', 'origin', origin);
  return root;
}

const hold = (s, text, paths) => s.nsit('remember', '--kind', 'hold', '--text', text, '--who', 'Jonas', '--when', 'today', '--why', 'a review is open', '--until', 'Jonas says so', '--paths', paths);

test('teams: a pattern covers an org, an exact entry in another team wins, an unlisted project stays solo', () => {
  const org = teamRepo({ acme: { match: ['example.invalid/acme/*'] } });
  const shopTeam = teamRepo({ shop: { match: ['https://example.invalid/acme/shop.git'] } });
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: `${org} ${shopTeam}` };
  const data = tmpdir();

  // acme/web: only the org pattern fits. Named after the entry and its own part.
  const web = session(at('https://example.invalid/acme/web.git'), data, env);
  assert.match(ctxOf(web.start()), /team mode: holds/);
  const w = hold(web, 'Nobody changes server/api in web', 'server/api/**');
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stdout, /Shared with the team/);
  assert.match(web.nsit('team', 'status').stdout, /shared as "acme\/web" with /);

  // acme/shop: the org pattern fits too, but the other team lists it exactly.
  const shopRoot = at('git@example.invalid:acme/shop.git');
  const shop = session(shopRoot, data, env);
  assert.match(ctxOf(shop.start()), /team mode: holds/);
  assert.match(shop.nsit('team', 'status').stdout, new RegExp(`shared as "shop" with ${shopTeam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const s = hold(shop, 'Nobody changes server/api in shop', 'server/api/**');
  assert.equal(s.status, 0, s.stderr);
  shop.prompt('Change the export.');
  assert.ok(denied(shop.pre('Edit', { file_path: path.join(shopRoot, 'server/api/checks.js'), old_string: 'a', new_string: 'b' })), "shop's own hold applies");

  const inOrg = memoriesIn(org), inShop = memoriesIn(shopTeam);
  assert.equal(inOrg.length, 1);
  assert.match(inOrg[0], /in web/);
  assert.match(inOrg[0], /repo: "acme\/web"/);
  assert.equal(inShop.length, 1);
  assert.match(inShop[0], /in shop/);

  // A project of another owner: no team line, kept locally, pushed nowhere; web's hold doesn't reach it.
  const otherRoot = at('https://example.invalid/someone-else/tool.git');
  const other = session(otherRoot, data, env);
  assert.doesNotMatch(ctxOf(other.start()) || '', /team/i);
  other.prompt('Change the export.');
  assert.ok(!denied(other.pre('Edit', { file_path: path.join(otherRoot, 'server/api/checks.js'), old_string: 'a', new_string: 'b' })));
  const o = hold(other, 'Nobody changes server/api in tool', 'server/api/**');
  assert.equal(o.status, 0, o.stderr);
  assert.doesNotMatch(o.stdout, /team/i);
  assert.equal(memoriesIn(org).length, 1);
  assert.equal(memoriesIn(shopTeam).length, 1);
  assert.match(other.nsit('team', 'status').stdout, /not shared/);

  // Connecting it: with two teams, which one must be said.
  const c1 = other.nsit('team', 'connect');
  assert.notEqual(c1.status, 0);
  assert.match(c1.stderr, /--team/);
  const c2 = other.nsit('team', 'connect', '--team', shopTeam);
  assert.equal(c2.status, 0, c2.stderr);
  assert.match(c2.stdout, /shared as "tool" with /);
  assert.match(c2.stdout, /Everyone with access to that team repo/);
});

test('teams: patterns need a host and an owner; a URL with a token is left out with a warning', () => {
  assert.equal(fit('*', 'example.invalid/acme/shop'), null);
  assert.equal(fit('example.invalid/*/*', 'example.invalid/acme/shop'), null);
  assert.equal(fit('**', 'example.invalid/acme/shop'), null);
  assert.deepEqual(fit('git@example.invalid:acme/*', 'example.invalid/acme/shop'), { score: 'example.invalid/acme/'.length, part: 'shop' });
  assert.equal(fit('example.invalid/acme/*', 'example.invalid/acme/sub/shop'), null);
  assert.equal(fit('example.invalid/acme/**', 'example.invalid/acme/sub/shop').part, 'sub/shop');
  assert.equal(fit('https://example.invalid/acme/shop.git', 'example.invalid/acme/shop').score, 10000);

  const bad = ['https://user', 'secret-value@example.invalid/acme/memory.git'].join(':');
  const cfg = teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: `${bad}, git@example.invalid:acme/memory.git` });
  assert.equal(cfg.teams.length, 1);
  assert.match(cfg.warning, /password or token/);
  assert.doesNotMatch(cfg.url, /secret-value/);
  assert.match(teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: bad }).error, /team mode is off/);
  assert.equal(teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: 'a.invalid:x/m.git a.invalid:x/m.git' }).teams.length, 1);
});
