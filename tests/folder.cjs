const { launch } = require('./launch.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-test-')));
  const folder = path.join(root, 'project <safe>');
  const file = path.join(root, 'file.txt');
  await fs.mkdir(folder); await fs.writeFile(file, 'synthetic');
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }) => {
      globalThis.results = [];
      dialog.showOpenDialog = async (_window, options) => {
        if (JSON.stringify(options.properties) !== JSON.stringify(['openDirectory', 'createDirectory'])) throw new Error('Unexpected dialog');
        const next = globalThis.results.shift();
        if (next === 'wait') return new Promise((resolve) => { globalThis.resolveDialog = resolve; });
        return next ? { canceled: false, filePaths: [next] } : { canceled: true, filePaths: [] };
      };
    });
    const queue = (value) => app.evaluate((_electron, v) => globalThis.results.push(v), value);
    // An empty folder is set up only if the user agrees: declining leaves the project without a folder and the folder untouched.
    await app.evaluate(({ dialog }) => { globalThis.answerSetup = dialog.showMessageBox; dialog.showMessageBox = async (_window, options) => { globalThis.setupAsked = options; return { response: 0 }; }; });
    await queue(folder);
    await page.getByRole('button', { name: 'Choose folder' }).click();
    for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.setupAsked)); i++) await page.waitForTimeout(50);
    assert.match((await app.evaluate(() => globalThis.setupAsked)).detail, /This folder is empty\. Ensemble will create a small starter project/);
    assert.equal(await page.getByText('No folder').count(), 1);
    assert.deepEqual(await fs.readdir(folder), []);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = globalThis.answerSetup; });
    await queue(folder);
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByText(folder, { exact: true }).waitFor();
    assert.deepEqual((await fs.readdir(folder)).sort(), ['.git', 'package.json', 'src', 'test']);
    assert.equal(await page.locator('.folder-bar strong').textContent(), 'project <safe>');
    assert.equal(await page.getByRole('group', { name: 'Folder' }).count(), 1);
    await page.getByLabel('Your message').fill('Draft remains');
    // A folder belongs to its project: opening another project's brief leaves it behind, and it is back on return.
    await page.getByRole('button', { name: 'Brief: Search notes', exact: true }).click();
    assert.equal(await page.getByText(folder, { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Live PM' }).click();
    assert.equal(await page.getByLabel('Your message').inputValue(), 'Draft remains');
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    const longFolder = path.join(root, 'long-project-'.repeat(16));
    await fs.mkdir(longFolder);
    await queue(longFolder);
    await page.getByRole('button', { name: 'Replace folder' }).click();
    await page.getByText(longFolder, { exact: true }).waitFor();
    for (const selector of ['.folder-bar strong', '.folder-path']) {
      const element = page.locator(selector);
      assert.equal(await element.getAttribute('title'), await element.textContent());
      assert.equal(await element.evaluate((el) => getComputedStyle(el).textOverflow), 'ellipsis');
      assert.equal(await element.evaluate((el) => el.scrollWidth > el.clientWidth), true);
    }
    await queue('.');
    await page.getByRole('button', { name: 'Replace folder' }).click();
    await page.getByText('Please choose one existing folder, not a file.').waitFor();
    assert.equal(await page.getByText(longFolder, { exact: true }).count(), 1);
    await queue(folder);
    await page.getByRole('button', { name: 'Replace folder' }).click();
    await page.getByText(folder, { exact: true }).waitFor();
    await queue(null);
    await page.getByRole('button', { name: 'Replace folder' }).click();
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await page.getByText('No folder').count(), 1);
    await queue(file);
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByText('Please choose one existing folder, not a file.').waitFor();
    await page.getByLabel('Your message').fill('hello');
    await page.getByRole('button', { name: 'Send message' }).click();
    assert.equal(await page.getByText('hello', { exact: true }).count(), 1);
    await queue('wait');
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByRole('button', { name: 'Live PM' }).click();
    await app.evaluate((_electron, folder) => globalThis.resolveDialog({ canceled: false, filePaths: [folder] }), folder);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    await page.getByText(folder, { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Live PM' }).click();
    await queue('wait');
    await page.getByRole('button', { name: 'Replace folder' }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await app.evaluate((_electron, folder) => globalThis.resolveDialog({ canceled: false, filePaths: [folder] }), folder);
    await page.waitForTimeout(100);
    // Starting fresh keeps the folder, and the answer to the chooser opened before it is dropped.
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    const textDrag = await page.evaluate(() => {
      const data = new DataTransfer(); data.setData('text/plain', 'synthetic text');
      return ['dragenter', 'dragover', 'dragleave', 'drop'].map((type) => {
        const event = new DragEvent(type, { dataTransfer: data, cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    });
    assert.deepEqual(textDrag, [false, false, false, false]);
    assert.equal(await page.getByRole('alert').count(), 0);
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(['x'], 'one.txt')); data.items.add(new File(['x'], 'two.txt'));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    });
    await page.getByText('Drop exactly one folder.').waitFor();
    await page.evaluate(() => {
      const data = new DataTransfer(); data.items.add(new File(['x'], 'one.txt'));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    });
    await page.getByText('Please choose one existing folder, not a file.').waitFor();
    const cdp = await page.context().newCDPSession(page);
    const data = { items: [], files: [folder], dragOperationsMask: 1 };
    await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x: 300, y: 300, data });
    await cdp.send('Input.dispatchDragEvent', { type: 'drop', x: 300, y: 300, data });
    await page.getByText(folder, { exact: true }).waitFor({ timeout: 3000 });
    const fileData = { items: [], files: [file], dragOperationsMask: 1 };
    await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x: 300, y: 300, data: fileData });
    await cdp.send('Input.dispatchDragEvent', { type: 'drop', x: 300, y: 300, data: fileData });
    await page.getByText('Please choose one existing folder, not a file.').waitFor();
    assert.equal(await page.getByText(folder, { exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Clear folder' }).click();
    assert.equal(await page.getByText('No folder').count(), 1);
    console.log('Electron project tests passed');
  } finally { await app.close(); await fs.rm(root, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
