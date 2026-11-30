const { _electron: electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Launch the built app with its own user data directory, so tests never read or overwrite the real saved workspace. */
exports.launch = async (userData) => {
  if (!userData) {
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-user-data-'));
    process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true }));
  }
  return electron.launch({ args: [path.join(__dirname, '..'), `--user-data-dir=${userData}`] });
};
