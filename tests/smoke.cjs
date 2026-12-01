const { launch } = require('./launch.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const app = await launch();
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
    // The navigation calls its entries Projects; the old label is gone.
    assert.equal(await page.getByRole('navigation', { name: 'Projects' }).count(), 1);
    assert.equal(await page.getByText(/conversations/i).count(), 0);
    // The details panel is called Workspace; nothing visible or labelled still says Canvas.
    assert.equal(await page.getByRole('heading', { name: 'Workspace', exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => /canvas/i.test(document.body.innerText) || [...document.querySelectorAll('[aria-label], [title]')].some((node) => /canvas/i.test(`${node.getAttribute('aria-label')} ${node.getAttribute('title')}`))), false);
    const reset = page.getByRole('button', { name: 'Reset layout' });
    assert.equal(await reset.isDisabled(), true);
    // Briefs are nested under their project; opening one opens that project with the brief in Workspace.
    assert.equal(await page.getByText(/proposal/i).count(), 0);
    assert.equal(await page.getByRole('list', { name: 'Live PM briefs' }).count(), 0);
    const sortBrief = page.getByRole('list', { name: 'Bookmark sorting briefs' }).getByRole('button', { name: 'Brief: Sort bookmarks', exact: true });
    const searchBrief = page.getByRole('list', { name: 'Notes search briefs' }).getByRole('button', { name: 'Brief: Search notes', exact: true });
    const message = page.getByLabel('Your message');
    await message.fill('Live draft');
    await searchBrief.focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('[data-panel="Chat"] .panel-controls span').textContent(), 'Project - Notes search');
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Search notes' }).count(), 1);
    assert.equal(await searchBrief.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Live PM' }).click();
    assert.equal(await message.inputValue(), 'Live draft');
    assert.equal(await page.getByText('Space for the details').count(), 1);
    assert.equal(await searchBrief.getAttribute('aria-pressed'), 'false');
    // The Briefs tab lists the project's briefs; one opens from the list and the list is a click back.
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await page.getByText('Space for the details').count(), 0);
    const briefList = page.locator('.canvas').getByRole('list', { name: 'Briefs' });
    assert.deepEqual(await briefList.getByRole('button').locator('strong').allTextContents(), ['Sort bookmarks']);
    await briefList.getByRole('button', { name: /Sort bookmarks/ }).click();
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Sort bookmarks' }).count(), 1);
    await page.getByRole('button', { name: '← All briefs' }).click();
    assert.equal(await briefList.count(), 1);
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Sort bookmarks' }).count(), 0);
    // Return alone sends and empties the composer; Shift+Return and Command+Return do not send.
    await message.fill('Example');
    await message.press('Shift+Enter');
    await message.press('Meta+Enter');
    assert.equal(await page.getByRole('button', { name: 'Open brief' }).count(), 0);
    assert.equal(await message.inputValue(), 'Example\n');
    await message.pressSequentially('request');
    await message.press('Enter');
    await page.getByText('Example\nrequest', { exact: true }).waitFor();
    assert.equal(await message.inputValue(), '');
    assert.equal(await message.evaluate((element) => element === document.activeElement && element.selectionStart === 0 && element.selectionEnd === 0), true);
    await page.getByRole('button', { name: 'Open brief' }).click();
    // Messages render Markdown, including tables, as elements; markup in a message stays text.
    await message.fill('## Plan\n\n- **Bold** and `code`\n\n| Option | Cost |\n|---|--:|\n| A <b>x</b> | 1 |\n| B | 2 |');
    await message.press('Enter');
    const table = page.getByLabel('Conversation messages').getByRole('table');
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['Option', 'Cost']);
    assert.deepEqual(await table.getByRole('cell').allTextContents(), ['A <b>x</b>', '1', 'B', '2']);
    assert.equal(await table.getByRole('cell').nth(1).evaluate((cell) => cell.style.textAlign), 'right');
    const timelineMessages = page.getByLabel('Conversation messages');
    assert.equal(await timelineMessages.getByRole('heading', { name: 'Plan' }).count(), 1);
    assert.equal(await timelineMessages.locator('li strong').textContent(), 'Bold');
    assert.equal(await timelineMessages.locator('li code').textContent(), 'code');
    assert.equal(await timelineMessages.locator('b').count(), 0);
    // Copy brief sends the brief's text to the OS clipboard; the test records it instead of overwriting the real one.
    await app.evaluate(({ clipboard }) => { clipboard.writeText = (text) => { globalThis.copiedText = text; }; });
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await page.getByText('Brief copied', { exact: true }).waitFor();
    const heading = await page.locator('.canvas-brief h3').textContent();
    const copiedText = await app.evaluate(() => globalThis.copiedText);
    assert.match(copiedText, /^Title: .+\nOutcome: .+\nScope: .+\nHow to check: .+$/);
    assert.equal(copiedText.split('\n')[0], `Title: ${heading}`);
    for (const invalid of ['', ' ', 'x'.repeat(16001), 7]) assert.equal(await page.evaluate((text) => window.systemClipboard.writeText(text).then(() => false, () => true), invalid), true);
    assert.equal(await app.evaluate(() => globalThis.copiedText), copiedText);
    await message.fill('Unfinished draft');
    assert.equal(await sortBrief.getAttribute('aria-pressed'), 'true');
    await searchBrief.click();
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Sort bookmarks' }).count(), 1);
    // Workspace has a place for each project document beside the brief; they are empty for now.
    const tabs = page.getByRole('tablist', { name: 'Project documents' });
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['Briefs', 'Data model', 'Design system', 'Architecture', 'Glossary']);
    assert.equal(await tabs.getByRole('tab', { name: 'Briefs', exact: true }).getAttribute('aria-selected'), 'true');
    await tabs.getByRole('tab', { name: 'Data model' }).click();
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Data model' }).count(), 1);
    assert.equal(await page.locator('.canvas').getByText('Nothing here yet.', { exact: true }).count(), 1);
    assert.equal(await sortBrief.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Sort bookmarks' }).count(), 0);
    assert.equal(await message.inputValue(), 'Unfinished draft');
    // The choice belongs to the project, and opening a brief returns to it.
    await page.getByRole('button', { name: 'Live PM' }).click();
    assert.equal(await tabs.getByRole('tab', { name: 'Briefs', exact: true }).getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await tabs.getByRole('tab', { name: 'Data model' }).getAttribute('aria-selected'), 'true');
    await tabs.getByRole('tab', { name: 'Briefs', exact: true }).click();
    assert.equal(await briefList.count(), 1);
    await sortBrief.click();
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Sort bookmarks' }).count(), 1);
    await page.getByRole('button', { name: 'Notes search' }).click();
    assert.equal(await page.locator('.canvas').getByText('Sort bookmarks', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Bookmark sorting' }).click();
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.locator('.canvas').getByText('Sort bookmarks', { exact: true }).count(), 1);
    await page.evaluate(() => { window.__chatNode = document.querySelector('[data-panel="Chat"]'); });
    await page.getByRole('button', { name: 'Move Chat right' }).click();
    assert.equal(await page.evaluate(() => window.__chatNode === document.querySelector('[data-panel="Chat"]')), true);
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.locator('.canvas').getByText('Sort bookmarks', { exact: true }).count(), 1);
    const divider = page.getByRole('separator', { name: 'Resize Navigation and Workspace' });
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
    assert.equal(await reset.isDisabled(), false);
    await reset.click();
    assert.equal(await reset.isDisabled(), true);
    assert.deepEqual(await page.locator('[data-panel]').evaluateAll((nodes) => nodes.map((node) => node.dataset.panel)), ['Navigation', 'Chat', 'Workspace']);
    assert.equal(await message.inputValue(), 'Unfinished draft');
    assert.equal(await page.locator('.canvas').getByText('Sort bookmarks', { exact: true }).count(), 1);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 620));
    await message.fill('Second request');
    await page.getByRole('button', { name: 'Send message' }).click();
    await message.fill('Third request');
    await page.getByRole('button', { name: 'Send message' }).click();
    const timeline = page.getByLabel('Conversation messages');
    assert.equal(await timeline.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight < 2), true);
    assert.ok(await page.getByRole('button', { name: 'Send message' }).isVisible());
    // The theme button steps through system, light and dark, and the page takes the chosen look.
    const themeButton = page.getByRole('button', { name: /^Theme:/ });
    const look = () => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()]);
    assert.equal(await themeButton.getAttribute('aria-label'), 'Theme: System');
    await themeButton.click();
    assert.equal(await themeButton.getAttribute('aria-label'), 'Theme: Light');
    assert.deepEqual(await look(), ['light', '#fbfbf8']);
    await themeButton.click();
    assert.equal(await themeButton.getAttribute('aria-label'), 'Theme: Dark');
    assert.deepEqual(await look(), ['dark', '#161c18']);
    assert.equal(await message.inputValue(), '');
    await themeButton.click();
    assert.equal(await themeButton.getAttribute('aria-label'), 'Theme: System');
    // Projects are added, renamed and deleted in Navigation.
    const projects = page.getByRole('navigation', { name: 'Projects' });
    const chatTitle = page.locator('[data-panel="Chat"] .panel-controls span');
    const names = () => projects.locator('.conversation-choice').allTextContents();
    assert.equal(await projects.getByText('PROJECTS', { exact: true }).count(), 1);
    assert.equal(await page.getByText('RECENT').count(), 0);
    await projects.getByRole('button', { name: 'Add project' }).click();
    const rename = projects.getByRole('textbox', { name: 'Project name' });
    assert.equal(await rename.evaluate((input) => input === document.activeElement), true);
    await rename.fill('  Reading   list  ');
    await rename.press('Enter');
    assert.deepEqual(await names(), ['Live PM', 'Bookmark sorting', 'Notes search', 'Reading list']);
    assert.equal(await chatTitle.textContent(), 'Project - Reading list');
    // A new project talks to the local PM and starts empty.
    assert.equal(await page.getByText('Local Ollama · qwen3.5:4b').count(), 1);
    assert.equal(await message.inputValue(), '');
    assert.equal(await page.getByText('Space for the details').count(), 1);
    // Clicking the open project's name renames it; Escape or an empty name keeps the old one.
    await projects.getByRole('button', { name: 'Reading list' }).click();
    assert.equal(await rename.inputValue(), 'Reading list');
    await rename.fill('Discarded');
    await rename.press('Escape');
    await projects.getByRole('button', { name: 'Reading list' }).click();
    await rename.fill('   ');
    await rename.press('Enter');
    assert.equal(await chatTitle.textContent(), 'Project - Reading list');
    await projects.getByRole('button', { name: 'Reading list' }).click();
    await rename.fill('Books');
    await page.getByLabel('Your message').click();
    assert.equal(await chatTitle.textContent(), 'Project - Books');
    // Clicking another project only opens it.
    await projects.getByRole('button', { name: 'Notes search' }).click();
    assert.equal(await rename.count(), 0);
    assert.equal(await chatTitle.textContent(), 'Project - Notes search');
    // Deleting asks first, then removes the project and opens a neighbour.
    const remove = (name) => projects.locator('.project-row', { hasText: name }).getByRole('button', { name: 'Delete project' });
    await page.evaluate(() => { window.confirm = (text) => { window.asked = text; return false; }; });
    await projects.locator('.project-row', { hasText: 'Notes search' }).hover();
    await remove('Notes search').click();
    assert.match(await page.evaluate(() => window.asked), /Delete “Notes search”\?/);
    assert.equal((await names()).length, 4);
    await page.evaluate(() => { window.confirm = () => true; });
    await remove('Notes search').click();
    assert.deepEqual(await names(), ['Live PM', 'Bookmark sorting', 'Books']);
    assert.equal(await chatTitle.textContent(), 'Project - Books');
    assert.equal(await page.getByRole('list', { name: 'Notes search briefs' }).count(), 0);
    for (const name of ['Books', 'Bookmark sorting']) await remove(name).click();
    assert.deepEqual(await names(), ['Live PM']);
    assert.equal(await remove('Live PM').isDisabled(), true);
    console.log('Electron smoke passed');
  } finally {
    await app.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
