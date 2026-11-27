const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const app = await electron.launch({ args: [path.join(__dirname, '..')] });
  try {
    const page = await app.firstWindow();
    const preferences = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      return wc.getLastWebPreferences();
    });
    assert.equal(preferences.sandbox, true);
    assert.equal(preferences.contextIsolation, true);
    assert.equal(preferences.nodeIntegration, false);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    const message = page.getByLabel('Your message');
    await message.fill('Example request');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('button', { name: 'Open brief' }).click();
    await message.fill('Unfinished draft');
    await page.getByRole('button', { name: 'Notes search' }).click();
    assert.equal(await page.getByText('Sort bookmarks', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.getByText('Sort bookmarks', { exact: true }).count(), 1);
    await page.evaluate(() => { window.__chatNode = document.querySelector('[data-panel="Chat"]'); });
    await page.getByRole('button', { name: 'Move Chat right' }).click();
    assert.equal(await page.evaluate(() => window.__chatNode === document.querySelector('[data-panel="Chat"]')), true);
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.getByText('Sort bookmarks', { exact: true }).count(), 1);
    const divider = page.getByRole('separator', { name: 'Resize Navigation and Canvas' });
    const before = await page.locator('[data-panel="Navigation"]').boundingBox();
    await divider.focus();
    await page.keyboard.press('ArrowRight');
    const after = await page.locator('[data-panel="Navigation"]').boundingBox();
    assert.ok(after.width > before.width);
    const box = await divider.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2, { steps: 3 });
    await page.mouse.up();
    assert.ok((await page.locator('[data-panel="Navigation"]').boundingBox()).width < after.width);
    await page.getByRole('button', { name: 'Reset layout' }).click();
    assert.deepEqual(await page.locator('[data-panel]').evaluateAll((nodes) => nodes.map((node) => node.dataset.panel)), ['Navigation', 'Chat', 'Canvas']);
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.getByText('Sort bookmarks', { exact: true }).count(), 1);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 620));
    await message.fill('Second request');
    await page.getByRole('button', { name: 'Send message' }).click();
    await message.fill('Third request');
    await page.getByRole('button', { name: 'Send message' }).click();
    const timeline = page.getByLabel('Conversation messages');
    assert.equal(await timeline.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight < 2), true);
    assert.ok(await page.getByRole('button', { name: 'Send message' }).isVisible());
    console.log('Electron smoke passed');
  } finally {
    await app.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
