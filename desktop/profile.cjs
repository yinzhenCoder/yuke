'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Keep the existing single-instance lock, alert history and Chats directory together.
function profileDirectory(current, appData) {
  const candidates = [current, path.join(appData, '重置了没'), path.join(appData, '余刻')];
  return candidates.find(dir => fs.existsSync(path.join(dir, 'state.json'))) ?? current;
}
module.exports = { profileDirectory };
