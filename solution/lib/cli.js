// nsit: the command Claude runs (through the Bash tool) to work with project memories.
import { identify } from './project.js';
import { openStore, dataRoot } from './store.js';
import { attribution } from './render.js';
import { whoami } from './project.js';

const HELP = `nsit: project memory for Claude Code (never-say-it-twice)

  nsit status          where this project's memories are kept, and how many
  nsit list [--all]    active memories (--all includes ended ones)
  nsit help            this text
`;

const BOOLEAN = new Set(['all', 'as-is', 'json']);

// --flag value, --flag=value; boolean flags never take a value (so `--all hold` keeps `hold`).
export function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (BOOLEAN.has(k)) opt[k] = v === undefined ? true : !/^(0|false|no)$/i.test(v);
      else if (v !== undefined) opt[k] = v;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const commands = {
  help() { process.stdout.write(HELP); return 0; },

  status() {
    const project = identify(process.env.NSIT_PROJECT_ROOT || process.cwd());
    const store = openStore(project);
    const active = store.list().length, all = store.list({ status: null }).length;
    process.stdout.write(`project: ${project.root}\nstore: ${store.dir}\nmemories: ${active} active, ${all - active} ended\nnode: ${process.version}\n`);
    return 0;
  },

  list({ opt }) {
    const project = identify(process.env.NSIT_PROJECT_ROOT || process.cwd());
    const store = openStore(project);
    const items = store.list({ status: opt.all ? null : 'active' });
    if (!items.length) { process.stdout.write('No memories recorded for this project.\n'); return 0; }
    const me = whoami(project.root);
    for (const { meta, body } of items) {
      process.stdout.write(`${meta.id}  ${meta.kind}${meta.status === 'ended' ? ' (ended)' : ''}  ${attribution(meta, { me })}\n  ${body.split('\n')[0]}\n`);
    }
    return 0;
  },
};

export async function main(argv) {
  const { pos, opt } = parseArgs(argv);
  const name = pos.shift() || 'help';
  const cmd = commands[name];
  if (!cmd) { process.stderr.write(`nsit: unknown command "${name}". Run: nsit help\n`); return 2; }
  try {
    dataRoot();
  } catch (e) {
    if (name !== 'help') { process.stderr.write(`nsit: ${e.message}\n`); return 1; }
  }
  return cmd({ pos, opt });
}

