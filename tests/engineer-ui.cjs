const { launch } = require('./launch.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-ui-')));
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ app, dialog }, folder) => {
      const req = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      req('./dist-electron/pm.js').askPM = async () => ({ kind: 'brief', text: 'Draft ready', title: 'New UI', changes: 'Add a button', staysSame: 'Existing behavior', checks: 'Button works' });
      req('./dist-electron/engineer/run.js').run = (plan, brief) => { globalThis.engineerArgs = [plan.folder, brief]; return new Promise((resolve) => { globalThis.finishEngineer = resolve; }); };
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      dialog.showMessageBox = async () => ({ response: 1 });
    }, folder);
    // A run starts a moment after the window shows it, once the folder's committed files have been listed; finish the one that has.
    const finish = async (result) => {
      for (let i = 0; i < 100 && !(await app.evaluate(() => typeof globalThis.finishEngineer === 'function')); i++) await page.waitForTimeout(50);
      await app.evaluate((_, value) => { const resolve = globalThis.finishEngineer; globalThis.finishEngineer = undefined; resolve(value); }, result);
    };
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByText(folder, { exact: true }).waitFor();
    await page.getByLabel('Your message').fill('Add a button');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('button', { name: 'Open brief' }).click();
    const run = page.getByRole('button', { name: 'Implement this' });
    // With the brief open, the first suggested next step is to implement it, and taking it starts the same run as the button.
    const step = page.getByRole('group', { name: 'Suggested next steps' }).getByRole('button').first();
    assert.equal(await step.textContent(), 'Implement the brief');
    await step.click();
    await page.getByText('Building candidate…').waitFor();
    // The run starts a moment after the window shows it, once the folder's committed files have been listed.
    for (let i = 0; i < 100 && !(await app.evaluate(() => globalThis.engineerArgs)); i++) await page.waitForTimeout(50);
    const args = await app.evaluate(() => globalThis.engineerArgs);
    assert.equal(args[0], folder); assert.match(args[1], /Add a button/);
    await finish({ commit: 'abc', replacement: 'proposed code', diff: 'synthetic diff', attempts: 2, lint: { status: 'passed', exitCode: 0, output: 'lint output' }, build: { status: 'failed', exitCode: 1, output: 'build output' }, test: { status: 'not_run', exitCode: null, output: '' } });
    await page.getByText('Build failed', { exact: true }).waitFor();
    assert.equal(await step.textContent(), 'Try the Engineer again');
    await page.getByText('The Engineer took 2 attempts').waitFor();
    await page.getByRole('heading', { name: 'Lint: passed' }).waitFor();
    await page.getByText('proposed code', { exact: true }).waitFor();
    await page.getByText('synthetic diff', { exact: true }).waitFor();
    // Leaving the conversation and coming back keeps the result, including one that finished while away.
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await page.getByText('proposed code').count(), 0);
    await page.getByRole('button', { name: 'Live PM' }).click();
    await page.getByText('Build failed', { exact: true }).waitFor();
    await page.getByText('proposed code', { exact: true }).waitFor();
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    await run.click();
    await page.getByText('Building candidate…').waitFor();
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    await finish({ commit: 'away', replacement: 'finished while away', diff: 'away diff', build: { status: 'passed', exitCode: 0, output: '' }, test: { status: 'failed', exitCode: 1, output: '' } });
    await page.getByRole('button', { name: 'Live PM' }).click();
    await page.getByText('finished while away', { exact: true }).waitFor();
    await run.click();
    await page.getByText('Building candidate…').waitFor();
    await page.getByRole('button', { name: 'Clear folder' }).click();
    await finish({ commit: 'stale', replacement: 'stale code', build: { status: 'passed', exitCode: 0, output: '' }, test: { status: 'failed', exitCode: 1, output: 'test output' } });
    await page.waitForTimeout(100);
    assert.equal(await page.getByText('stale code').count(), 0);
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await run.click();
    await page.getByText('Building candidate…').waitFor();
    await finish({ commit: 'def', replacement: 'second code', build: { status: 'passed', exitCode: 0, output: '' }, test: { status: 'failed', exitCode: 1, output: 'test output' } });
    await page.getByText('Test failed', { exact: true }).waitFor();
    // A newer brief must not inherit an older run's eventual result.
    await run.click();
    await page.getByText('Building candidate…').waitFor();
    await page.getByLabel('Your message').fill('Change the brief');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].filter((button) => button.textContent === 'Open brief').length === 2);
    await page.getByRole('button', { name: 'Open brief' }).last().click();
    await finish({ commit: 'old-brief', replacement: 'old brief result', build: { status: 'passed', exitCode: 0, output: '' }, test: { status: 'passed', exitCode: 0, output: '' } });
    await page.waitForTimeout(100);
    assert.equal(await page.getByText('old brief result').count(), 0);

    // A self-repo target change must discard the previous tested result and Apply button.
    const selfRoot = await app.evaluate(async ({ app, dialog }) => {
      const root = await process.getBuiltinModule('fs/promises').realpath(app.getAppPath());
      const commit = process.getBuiltinModule('child_process').execFileSync('/usr/bin/git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const req = process.getBuiltinModule('module').createRequire(root + '/package.json');
      const engine = req('./dist-electron/engineer/run.js');
      const pending = engine.run;
      engine.run = async (plan, brief) => plan.folder === root ? { commit, targetPath: plan.target, replacement: 'synthetic', diff: 'synthetic', build: { status: 'passed' }, test: { status: 'passed' } } : pending(plan, brief);
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
      return root;
    });
    await page.getByRole('button', { name: 'Replace folder' }).click();
    await page.getByText(selfRoot, { exact: true }).waitFor();
    await run.click();
    await page.getByRole('button', { name: 'Apply change' }).waitFor();
    assert.equal(await step.textContent(), 'Apply the tested change');
    await page.getByLabel('Target file').selectOption('src/WorkspacePanel.tsx');
    assert.equal(await page.getByRole('button', { name: 'Apply change' }).count(), 0);
    assert.equal(await page.getByText('Build and test passed').count(), 0);
    await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, folder);
    await page.getByRole('button', { name: 'Replace folder' }).click();
    await page.getByText(folder, { exact: true }).waitFor();

    // Starting fresh also detaches an in-flight result.
    await run.click();
    await page.getByText('Building candidate…').waitFor();
    await page.evaluate(() => { window.confirm = () => true; });
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await finish({ commit: 'old-session', replacement: 'old session result', build: { status: 'passed', exitCode: 0, output: '' }, test: { status: 'passed', exitCode: 0, output: '' } });
    await page.waitForTimeout(100);
    assert.equal(await page.getByText('old session result').count(), 0);
    // Starting fresh keeps the folder but not the conversation the old run belonged to.
    assert.equal(await page.getByRole('button', { name: 'Open brief' }).count(), 0);
    await page.getByRole('button', { name: 'Notes search' }).click();
    await page.getByLabel('Your message').fill('sample');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('button', { name: 'Open brief' }).click();
    assert.equal(await run.count(), 0);
    console.log('Engineer UI tests passed');
  } finally { await app.close(); await fs.rm(folder, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
