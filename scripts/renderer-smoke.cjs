const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(process.cwd(), 'dist');
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid path');
    const data = await fs.readFile(file);
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[ext] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    const message = page.getByLabel('Your message');
    await message.fill('Example request');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('button', { name: 'Open brief' }).click();
    assert.equal(await page.locator('.workspace-panel').getByRole('heading', { name: 'Sort bookmarks' }).count(), 1);
    await message.fill('Unfinished draft');
    await page.getByRole('button', { name: 'Notes search' }).click();
    assert.equal(await page.locator('.workspace-panel').getByRole('heading', { name: 'Sort bookmarks' }).count(), 0);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.getByText('Example request', { exact: true }).count(), 1);
    assert.equal(await page.locator('.workspace-panel').getByRole('heading', { name: 'Sort bookmarks' }).count(), 1);
    console.log('Renderer smoke passed');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
