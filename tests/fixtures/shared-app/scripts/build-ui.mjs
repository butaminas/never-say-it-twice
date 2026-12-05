// Builds the UI: copies ui/src into ui/build. No bundler needed for plain ES modules.
import { cpSync, rmSync } from 'node:fs';

rmSync('ui/build', { recursive: true, force: true });
cpSync('ui/src', 'ui/build', { recursive: true });
console.log('Built the UI into ui/build');
