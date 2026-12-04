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
  const app = await electron.launch({ args: [path.join(__dirname, '..'), `--user-data-dir=${userData}`] });
  // Until a test says otherwise, the one consent for a folder (setting it up if needed, the PM, the Engineer) is given without showing the native prompt.
  await app.evaluate(({ dialog }) => {
    const real = dialog.showMessageBox;
    const answers = { 'Use this folder': 1 };
    dialog.showMessageBox = async (...args) => { const asked = args.find((arg) => arg?.title in answers); return asked ? { response: answers[asked.title] } : real.apply(dialog, args); };
  });
  return app;
};
