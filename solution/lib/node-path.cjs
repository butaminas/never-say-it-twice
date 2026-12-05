'use strict';
// Remembers which Node binary worked, so the next hook tries it first. This is the one file outside
// store.js that writes to the plugin's data folder: it runs before the ES modules load.
var fs = require('fs');
var path = require('path');
exports.remember = function (execPath) {
  var data = process.env.CLAUDE_PLUGIN_DATA || process.env.NSIT_DATA;
  if (!data) return;
  var file = path.join(data, 'node-path');
  try {
    if (fs.readFileSync(file, 'utf8').trim() === execPath) return;
  } catch (e) { /* not written yet */ }
  try {
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(file, execPath + '\n');
  } catch (e) { /* not fatal */ }
};
