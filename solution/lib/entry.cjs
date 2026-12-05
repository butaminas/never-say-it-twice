'use strict';
// Entry point for hooks and the nsit command. Written in plain CommonJS so that even an old Node can
// parse it and report "too old" (exit 86); the callers then try another Node.
var major = parseInt(process.versions.node.split('.')[0], 10);
if (!(major >= 22)) process.exit(86);

var path = require('path');
var mode = process.argv[2];
var target = mode === 'cli' ? 'cli.js' : mode === 'sync' ? 'team.js' : 'hook.js'; // sync: team mode's background push
require('./node-path.cjs').remember(process.execPath);
import(path.join(__dirname, target)).then(function (m) {
  return m.main(process.argv.slice(3));
}).then(function (code) {
  process.exitCode = typeof code === 'number' ? code : 0;
}, function (err) {
  // A hook must never break the session: report on stderr (shown only in debug) and exit 0.
  process.stderr.write('never-say-it-twice: ' + (err && err.stack || err) + '\n');
  process.exitCode = mode === 'cli' ? 1 : 0;
});
