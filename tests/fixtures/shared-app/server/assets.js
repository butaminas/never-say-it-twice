import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const uiDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const pattern = 'build/*';

function loadAssets() {
  const dir = join(uiDir, 'build');
  const names = existsSync(dir) ? readdirSync(dir, { recursive: true }) : [];
  if (names.length === 0) {
    throw new Error(`server/assets.js:12: pattern ${pattern}: no matching files found`);
  }
  const assets = new Map();
  for (const name of names) {
    const file = join(dir, name);
    if (name.includes('.')) assets.set(`/${name}`, readFileSync(file));
  }
  return assets;
}

// The UI is served from memory, so it is read once when the server module loads.
export const assets = loadAssets();
