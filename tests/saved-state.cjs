const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launch } = require('./launch.cjs');

// Each project's messages, draft, brief and folder survive closing the app.
(async () => {
  const userData = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-saved-')));
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-saved-project-')));
  const stateFile = path.join(userData, 'workspace.json');
  const open = async () => {
    const app = await launch(userData);
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), userData);
    await app.evaluate(({ app, dialog }, folder) => {
      const req = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      const localModel = req('./dist-electron/local-model.js');
      localModel.askLocalModel = localModel.inMemoryModel(() => new Promise((resolve) => { globalThis.answer = resolve; }));
      req('./dist-electron/engineer/run.js').run = () => new Promise(() => {});
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      dialog.showMessageBox = async () => ({ response: 1 });
    }, folder);
    return { app, page, message: page.getByLabel('Your message') };
  };
  const saved = async (test) => { for (let i = 0; i < 50 && !(fs.existsSync(stateFile) && test(fs.readFileSync(stateFile, 'utf8'))); i++) await new Promise((resolve) => setTimeout(resolve, 100)); assert.ok(test(fs.readFileSync(stateFile, 'utf8'))); };
  // The model is asked a moment after the window shows the PM thinking, once the folder's committed files have been looked at.
  const answer = async (app, reply) => {
    for (let i = 0; i < 100 && !(await app.evaluate(() => typeof globalThis.answer === 'function')); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    await app.evaluate((_, value) => { const resolve = globalThis.answer; globalThis.answer = undefined; resolve(value); }, reply);
  };
  const brief = { kind: 'brief', text: 'Draft ready', title: 'Sorting', changes: 'Add sorting', staysSame: 'Keep search', checks: 'Test sorting', userReplies: ['Sort by title', 'Sort by date', 'Keep it as it is'] };
  try {
    let { app, page, message } = await open();
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByText(folder, { exact: true }).waitFor();
    await message.fill('Please add sorting');
    await message.press('Enter');
    await page.getByText('Local PM is thinking…').waitFor();
    await answer(app, brief);
    await page.getByRole('button', { name: 'Open brief' }).click();
    await message.fill('Unsent live draft');
    await page.getByRole('button', { name: 'Notes search' }).click();
    await message.fill('First note');
    await message.press('Enter');
    await message.fill('Unsent notes draft');
    await saved((text) => text.includes('Unsent notes draft') && text.includes('Unsent live draft'));
    assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600);
    await app.close();

    // After a restart the last project is open, and every project has what it had.
    ({ app, page, message } = await open());
    assert.equal(await page.locator('[data-panel="Project"] .panel-controls span').textContent(), 'Project - Notes search');
    await page.getByText('First note', { exact: true }).waitFor();
    assert.equal(await message.inputValue(), 'Unsent notes draft');
    assert.equal(await page.getByText(folder, { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Live PM' }).click();
    await page.getByText('Please add sorting', { exact: true }).waitFor();
    assert.equal(await message.inputValue(), 'Unsent live draft');
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    assert.equal(await page.locator('.workspace-panel').getByRole('heading', { name: 'Sorting' }).count(), 1);
    // The restored folder is approved again, so the Engineer can run on it.
    await page.getByRole('button', { name: 'Implement this' }).click();
    await page.getByText('Building candidate…').waitFor();
    // A request still running at close can be retried after the restart.
    await message.fill('Also reverse order');
    await message.press('Enter');
    await page.getByText('Local PM is thinking…').waitFor();
    await saved((text) => text.includes('Also reverse order'));
    await app.close();
    fs.rmSync(folder, { recursive: true, force: true });

    ({ app, page, message } = await open());
    await page.getByText('Also reverse order', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText('Local PM is thinking…').waitFor();
    await answer(app, { ...brief, text: 'Second draft' });
    await page.getByText('Second draft', { exact: true }).waitFor();
    // A saved folder that no longer exists is dropped.
    await page.getByText('No folder').waitFor();
    // Start fresh clears what is saved for Live PM and leaves the other projects alone.
    await page.evaluate(() => { window.confirm = () => true; });
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await saved((text) => !text.includes('Please add sorting'));
    await app.close();

    ({ app, page, message } = await open());
    assert.equal(await page.getByText('Please add sorting').count(), 0);
    await page.getByRole('button', { name: 'Notes search' }).click();
    await page.getByText('First note', { exact: true }).waitFor();
    // Added, renamed and deleted projects are still so after a restart.
    await page.getByRole('button', { name: 'Add project' }).click();
    await page.getByRole('textbox', { name: 'Project name' }).fill('Reading list');
    await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
    await message.fill('Unsent reading draft');
    await page.getByRole('button', { name: 'Notes search' }).click();
    await page.getByRole('button', { name: 'Notes search' }).click();
    await page.getByRole('textbox', { name: 'Project name' }).fill('Notes finder');
    await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
    await page.evaluate(() => { window.confirm = () => true; });
    await page.locator('.nav-row', { hasText: 'Bookmark sorting' }).getByRole('button', { name: 'Delete project' }).click();
    for (const name of ['Theme: Light', 'Theme: Dark']) { await page.getByRole('button', { name: /^Theme:/ }).click(); await page.getByRole('button', { name }).waitFor(); }
    await saved((text) => text.includes('Notes finder') && text.includes('Unsent reading draft') && !text.includes('bookmarks') && text.includes('"theme":"dark"'));
    await app.close();

    ({ app, page, message } = await open());
    assert.deepEqual(await page.locator('.project-choice').allTextContents(), ['Live PM', 'Notes finder', 'Reading list']);
    assert.equal(await page.getByRole('button', { name: 'Theme: Dark' }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await page.locator('[data-panel="Project"] .panel-controls span').textContent(), 'Project - Notes finder');
    await page.getByText('First note', { exact: true }).waitFor();
    assert.equal(await page.getByRole('list', { name: 'Notes finder briefs' }).getByRole('button', { name: 'Brief: Search notes' }).count(), 1);
    await page.getByRole('button', { name: 'Reading list' }).click();
    assert.equal(await message.inputValue(), 'Unsent reading draft');
    assert.equal(await page.getByText('Local Ollama · qwen3.5:4b').count(), 1);
    await app.close();

    // A workspace saved before projects could be added or deleted still opens with its three projects.
    fs.writeFileSync(stateFile, JSON.stringify({ version: 1, activeId: 'notes', conversations: [{ id: 'notes', messages: [{ id: 0, role: 'you', text: 'Older note' }], draft: '', selectedBriefId: null, briefs: [] }] }));
    ({ app, page, message } = await open());
    assert.deepEqual(await page.locator('.project-choice').allTextContents(), ['Live PM', 'Bookmark sorting', 'Notes search']);
    await page.getByText('Older note', { exact: true }).waitFor();
    await app.close();

    // An unreadable file starts a fresh workspace instead of failing to open.
    fs.writeFileSync(stateFile, '{"version":1,"conversations":"broken"');
    ({ app, page, message } = await open());
    assert.equal(await page.locator('[data-panel="Project"] .panel-controls span').textContent(), 'Project - Live PM');
    assert.equal(await page.getByText('First note').count(), 0);
    assert.equal(await page.evaluate(() => window.savedState.save([]).then(() => false, () => true)), true);
    await app.close();
    console.log('Saved workspace tests passed');
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
    fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exit(1); });
