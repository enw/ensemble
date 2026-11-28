const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-ipc-')));
  const app = await electron.launch({ args: [path.join(__dirname, '..')] });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ app, dialog }, folder) => {
      const requireFromApp = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      const engine = requireFromApp('./dist-electron/engineer.js');
      globalThis.calls = [];
      engine.engineer = async (...args) => { globalThis.calls.push(args); return { synthetic: true }; };
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      dialog.showMessageBox = async (_window, options) => { globalThis.confirmOptions = options; return { response: 0 }; };
    }, folder);
    const invoke = (request) => page.evaluate(async (request) => {
      try { return { result: await window.localEngineer.run(request) }; }
      catch (error) { return { error: error.message }; }
    }, request);
    assert.ok((await invoke({ folder, brief: 'change' })).error);
    await page.evaluate(() => window.projectFolder.choose());
    assert.ok((await invoke({ folder, brief: 'change', extra: true })).error);
    assert.ok((await invoke({ folder, brief: ' ' })).error);
    assert.equal((await invoke({ folder, brief: 'change' })).result, null);
    const options = await app.evaluate(() => globalThis.confirmOptions);
    assert.ok(options.detail.includes(folder));
    assert.ok(options.detail.includes('Brief:\nchange\n'));
    assert.ok(options.detail.includes(path.basename(folder)));
    assert.match(options.detail, /brief.*committed candidate source.*src\/index\.js.*test.*test\/index\.js.*sent to local Ollama/i);
    assert.match(options.detail, /build and test scripts will execute in Docker/i);
    assert.equal((await app.evaluate(() => globalThis.calls)).length, 0);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = () => new Promise((resolve) => { globalThis.confirm = resolve; });
    });
    const pending = invoke({ folder, brief: 'change' });
    await app.evaluate(() => new Promise((resolve) => {
      const wait = () => globalThis.confirm ? resolve() : setTimeout(wait, 10); wait();
    }));
    assert.ok((await invoke({ folder, brief: 'other' })).error);
    await app.evaluate(() => globalThis.confirm({ response: 1 }));
    assert.deepEqual((await pending).result, { synthetic: true });
    assert.deepEqual(await app.evaluate(() => globalThis.calls), [[folder, 'change']]);
    console.log('Engineer IPC tests passed');
  } finally { await app.close(); await fs.rm(folder, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
