const { launch } = require('./launch.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

(async () => {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-ipc-')));
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', folder, ...args], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: folder, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();
  git('init', '-q');
  await fs.mkdir(path.join(folder, 'src'));
  await fs.writeFile(path.join(folder, 'src/index.js'), 'base\n');
  git('add', 'src/index.js');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base');
  const commit = git('rev-parse', 'HEAD');
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ app, dialog }, folder) => {
      const requireFromApp = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      const engine = requireFromApp('./dist-electron/engineer/run.js');
      globalThis.calls = [];
      engine.run = async (plan, brief) => { globalThis.calls.push([plan.folder, plan.target, brief]); return { synthetic: true }; };
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      globalThis.asked = 0;
      dialog.showMessageBox = async (_window, options) => { globalThis.asked++; globalThis.confirmOptions = options; return { response: 1 }; };
    }, folder);
    const invoke = (request) => page.evaluate(async (request) => {
      try { return { result: await window.localEngineer.run(request) }; }
      catch (error) { return { error: error.message }; }
    }, request);
    const targetPath = 'src/index.js';
    // A run for a folder that was never chosen is refused.
    assert.ok((await invoke({ folder, brief: 'change', targetPath })).error);
    // Choosing a folder asks once, with everything the folder will be used for.
    assert.deepEqual((await page.evaluate(() => window.projectFolder.choose())).targets, [targetPath]);
    assert.equal(await app.evaluate(() => globalThis.asked), 1);
    const options = await app.evaluate(() => globalThis.confirmOptions);
    assert.equal(options.title, 'Use this folder');
    assert.ok(options.detail.includes(folder) && options.detail.includes(path.basename(folder)));
    assert.match(options.detail, /PM is sent the names of the folder's committed files/);
    assert.match(options.detail, /Engineer sends the brief and one committed file to the model.*offline in a sandbox that cannot read your other files/s);
    assert.match(options.detail, /only to local Ollama.*Applying a change to your files still asks first/s);
    assert.ok((await invoke({ folder, brief: 'change', targetPath, extra: true })).error);
    assert.ok((await invoke({ folder, brief: 'change' })).error);
    assert.ok((await invoke({ folder, brief: 'change', targetPath: 'test/index.js' })).error);
    assert.ok((await invoke({ folder, brief: ' ', targetPath })).error);
    assert.equal((await app.evaluate(() => globalThis.calls)).length, 0);
    // That was the folder's consent: a run goes ahead with no dialog of its own, and so does the next, but only one at a time.
    await app.evaluate(({ app }) => {
      const engine = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')('./dist-electron/engineer/run.js');
      engine.run = (plan, brief) => new Promise((resolve) => { globalThis.calls.push([plan.folder, plan.target, brief]); globalThis.finishRun = () => resolve({ synthetic: true }); });
    });
    const pending = invoke({ folder, brief: 'change', targetPath });
    await app.evaluate(() => new Promise((resolve) => { const wait = () => globalThis.finishRun ? resolve() : setTimeout(wait, 10); wait(); }));
    assert.ok((await invoke({ folder, brief: 'other', targetPath })).error);
    await app.evaluate(() => globalThis.finishRun());
    assert.deepEqual((await pending).result, { synthetic: true });
    assert.equal(await app.evaluate(() => globalThis.asked), 1);
    assert.deepEqual(await app.evaluate(() => globalThis.calls), [[folder, 'src/index.js', 'change']]);
    await app.evaluate(({ app, dialog }, commit) => {
      const engine = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')('./dist-electron/engineer/run.js');
      globalThis.status = 'failed';
      engine.run = async () => ({ commit, replacement: 'tested\n', diff: 'diff', build: { status: globalThis.status === 'test-failed' ? 'passed' : globalThis.status }, test: { status: globalThis.status === 'test-failed' ? 'failed' : 'passed' }, ...(globalThis.status === 'lint-failed' ? { lint: { status: 'failed' }, build: { status: 'passed' } } : {}) });
      dialog.showMessageBox = async () => ({ response: 1 });
    }, commit);
    const failed = (await invoke({ folder, brief: 'change', targetPath })).result;
    assert.equal(failed.applyToken, undefined);
    await app.evaluate(() => { globalThis.status = 'test-failed'; });
    assert.equal((await invoke({ folder, brief: 'change', targetPath })).result.applyToken, undefined);
    await app.evaluate(() => { globalThis.status = 'lint-failed'; });
    assert.equal((await invoke({ folder, brief: 'change', targetPath })).result.applyToken, undefined);
    await app.evaluate(() => { globalThis.status = 'passed'; });
    const passed = (await invoke({ folder, brief: 'change', targetPath })).result;
    assert.ok(passed.applyToken);
    const apply = (token) => page.evaluate(async (token) => {
      try { return await window.localEngineer.apply(token); } catch (error) { return { error: error.message }; }
    }, token);
    assert.ok((await apply({ token: passed.applyToken })).error);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
    assert.deepEqual(await apply(passed.applyToken), { applied: false });
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async (_window, options) => { globalThis.applyOptions = options; return { response: 1 }; }; });
    // For a Node project, Apply also commits the one file as Ensemble, and the dialog says so before it happens.
    assert.deepEqual(await apply(passed.applyToken), { applied: true, committed: true });
    assert.match((await app.evaluate(() => globalThis.applyOptions.detail)), /src\/index\.js.*committed to the project's git history as Ensemble \("engineer: apply a change"\).*nothing is pushed/s);
    assert.deepEqual([git('log', '-1', '--format=%an|%s'), git('status', '--porcelain')], ['Ensemble|engineer: apply a change', '']);
    assert.equal(await fs.readFile(path.join(folder, 'src/index.js'), 'utf8'), 'tested\n');
    assert.equal(git('diff', '--cached', '--name-only'), '');
    assert.ok((await apply(passed.applyToken)).error);
    const selfFolder = await app.evaluate(async ({ app, dialog }) => {
      const root = await process.getBuiltinModule('fs/promises').realpath(app.getAppPath());
      const req = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      req('./dist-electron/engineer/run.js').run = async (plan, brief) => { globalThis.selfArgs = [plan.folder, plan.target, brief]; return { synthetic: 'self' }; };
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
      dialog.showMessageBox = async (_window, options) => { globalThis.asked++; globalThis.confirmOptions = options; return { response: 1 }; };
      return root;
    });
    assert.deepEqual((await page.evaluate(() => window.projectFolder.choose())).targets, ['src/main.tsx', 'src/ProjectPanel.tsx', 'src/WorkspacePanel.tsx', 'src/Layout.tsx', 'src/Navigation.tsx', 'src/style.css']);
    assert.ok((await invoke({ folder: selfFolder, brief: 'change', targetPath })).error);
    assert.ok((await invoke({ folder: selfFolder, brief: 'change' })).error);
    assert.ok((await invoke({ folder: selfFolder, brief: 'change', targetPath: '../package.json' })).error);
    assert.deepEqual((await invoke({ folder: selfFolder, brief: 'change', targetPath: 'src/WorkspacePanel.tsx' })).result, { synthetic: 'self' });
    assert.deepEqual(await app.evaluate(() => globalThis.selfArgs), [selfFolder, 'src/WorkspacePanel.tsx', 'change']);
    // Ensemble's own checkout is agreed to like any other folder: once, when it was chosen.
    assert.equal(await app.evaluate(() => globalThis.asked), 2);
    console.log('Engineer IPC tests passed');
  } finally { await app.close(); await fs.rm(folder, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
