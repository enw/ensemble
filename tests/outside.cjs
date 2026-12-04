// Outside control end to end: the switch and its consent, an agent operating the real window over MCP, and the Activity panel.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launch } = require('./launch.cjs');
const { setUp } = require('../dist-electron/setup.js');

(async () => {
  // A folder that is already set up, so choosing it asks nothing.
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-outside-project-')));
  await setUp(folder, { kind: 'empty' });
  const app = await launch();
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await app.evaluate(({ app, dialog, clipboard }) => {
      const localModel = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')('./dist-electron/local-model.js');
      let count = 0;
      localModel.askLocalModel = localModel.inMemoryModel(async () => {
        count++;
        await (globalThis.pmGate ?? new Promise((resolve) => setTimeout(resolve, 50)));
        return { kind: 'brief', text: `Draft ${count}`, title: `Revision ${count}`, changes: 'Add sorting', staysSame: 'Keep search', checks: 'Test sorting', userReplies: ['Sort by title', 'Sort by date', 'Keep it as it is'] };
      });
      globalThis.consent = 0;
      dialog.showMessageBox = async (_window, options) => { globalThis.asked = options; return { response: globalThis.consent }; };
      clipboard.writeText = (text) => { globalThis.copied = text; };
    });
    const status = () => page.evaluate(() => window.outsideControl.status());

    // Activity starts as an idle pill; outside control is off and stays off unless the native prompt is accepted.
    await page.getByRole('button', { name: 'Activity: Idle' }).click();
    const panel = page.getByRole('complementary', { name: 'Activity' });
    const control = panel.getByRole('region', { name: 'Outside control' });
    assert.equal(await control.getByText('Off. Other programs cannot read or operate Ensemble.').count(), 1);
    assert.equal(await panel.getByText('Nothing is running.').count(), 1);
    await control.getByRole('button', { name: 'Turn on…' }).click();
    for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.asked)); i++) await page.waitForTimeout(50);
    await page.waitForTimeout(100);
    assert.match((await app.evaluate(() => globalThis.asked)).detail, /read your projects, conversations, briefs and folder paths/);
    assert.equal((await status()).enabled, false);
    await app.evaluate(() => { globalThis.consent = 1; });
    await control.getByRole('button', { name: 'Turn on…' }).click();
    await control.getByText(/^On at/).waitFor();
    const { url, token } = await status();
    // The token can be copied as part of the connection command but is never shown.
    await control.getByRole('button', { name: 'Copy connection command' }).click();
    await panel.getByText('Connection command copied').waitFor();
    assert.equal(await app.evaluate(() => globalThis.copied), `claude mcp add --transport http ensemble ${url} --header "Authorization: Bearer ${token}"`);
    assert.equal((await page.evaluate(() => document.body.innerText)).includes(token), false);

    let id = 0;
    const call = (name, args) => new Promise((resolve, reject) => {
      const request = http.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }, (response) => {
        let text = ''; response.on('data', (chunk) => { text += chunk; });
        response.on('end', () => { const { result } = JSON.parse(text); resolve(result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text)); });
      });
      request.on('error', reject); request.end(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }));
    });
    const run = (commandId, input) => call('ensemble_run', { commandId, input });

    // The agent reads the projects and tells the person what it plans to do.
    let overview = await call('ensemble_overview');
    assert.deepEqual([overview.projects.map((project) => project.title), overview.openProjectId, overview.working], [['Live PM', 'Bookmark sorting', 'Notes search'], 'live', false]);
    assert.deepEqual(await call('ensemble_report', { status: 'working', note: 'Setting up a project', plan: ['Add a project', 'Ask the PM', 'Read the brief'], step: 0 }), { shown: true });
    const agent = panel.getByLabel('Agent report');
    await agent.getByText('Agent is working').waitFor();
    assert.equal(await agent.getByText('Setting up a project').count(), 1);
    assert.equal(await agent.locator('li[aria-current="step"]').textContent(), 'Add a project');

    // It lists the commands, then runs them like the person would, including ones that take a value.
    const commands = await call('ensemble_commands');
    assert.equal(commands.find((command) => command.id === 'project.add').input, 'A name for the new project.');
    assert.equal(commands.find((command) => command.id === 'layout.reset').disabled, true);
    assert.equal(commands.some((command) => command.id.startsWith('workspace.brief:')), false);
    // Back-to-back commands each see what the one before changed: the message goes to the project just added.
    // A new project cannot be spoken to until it has a folder, which only the person at the window can choose.
    const [addedFirst, saidFirst] = await Promise.all([run('project.add', 'Scratch'), run('message.send', 'Too soon')]);
    assert.equal(addedFirst.ran, 'Add project');
    assert.match(saidFirst.error, /cannot run right now/);
    await app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, folder);
    assert.deepEqual(await run('folder.choose'), { ran: 'Choose folder' });
    await page.getByText(folder, { exact: true }).waitFor();
    assert.deepEqual(await run('message.send', 'Straight away'), { ran: 'Send message' });
    await call('ensemble_wait', { timeoutSeconds: 20 });
    overview = await call('ensemble_overview');
    assert.deepEqual(overview.projects.map((project) => [project.title, project.messages]), [['Live PM', 0], ['Bookmark sorting', 0], ['Notes search', 0], ['Scratch', 2]]);
    await run(`project.delete:${overview.openProjectId}`);
    assert.deepEqual(await run('project.add', 'From agent'), { ran: 'Add project' });
    assert.equal(await page.locator('[data-panel="Project"] .panel-controls span').textContent(), 'Project - From agent');
    assert.equal(await page.getByRole('textbox', { name: 'Project name' }).count(), 0);
    overview = await call('ensemble_overview');
    const projectId = overview.openProjectId;
    assert.equal(overview.projects.find((project) => project.id === projectId).title, 'From agent');
    await run('folder.choose');
    await page.getByText(folder, { exact: true }).waitFor();
    assert.match((await run('no.such.command')).error, /No such command/);
    assert.match((await run('layout.reset')).error, /cannot run right now/);
    assert.match((await run('workspace.briefs', 'x')).error, /takes no input/);

    // Sending a message leaves what the person is typing alone. While the PM replies, Activity shows the work and the queue.
    await page.getByLabel('Your message').fill('my own draft');
    await app.evaluate(() => { globalThis.pmGate = new Promise((resolve) => { globalThis.openGate = () => { globalThis.pmGate = undefined; resolve(); }; }); });
    assert.deepEqual(await run('message.send', 'Add sorting to bookmarks'), { ran: 'Send message' });
    assert.deepEqual(await run('message.send', 'Newest first stays default'), { ran: 'Send message' });
    await panel.getByRole('region', { name: 'Working' }).getByText('PM is replying').waitFor();
    assert.equal(await panel.getByRole('region', { name: 'Waiting' }).getByText('1 queued message, to steer the PM after this reply').count(), 1);
    assert.equal((await call('ensemble_overview')).working, true);
    assert.equal((await call('ensemble_wait', { timeoutSeconds: 1 })).working, true);
    await app.evaluate(() => globalThis.openGate());
    assert.equal((await call('ensemble_wait', { timeoutSeconds: 20 })).working, false);
    const project = await call('ensemble_project', { projectId });
    assert.deepEqual(project.conversation.map((message) => [message.from, message.text]), [['you', 'Add sorting to bookmarks'], ['pm', 'Draft 2'], ['you', 'Newest first stays default'], ['pm', 'Draft 3']]);
    assert.deepEqual(project.briefs.map((brief) => [brief.title, brief.kind, brief.changes]), [['Revision 2', 'pm', 'Add sorting'], ['Revision 3', 'pm', 'Add sorting']]);
    assert.equal(project.draft, 'my own draft');
    assert.equal(await page.getByLabel('Your message').inputValue(), 'my own draft');
    assert.deepEqual(await call('ensemble_project', { projectId: 'nope' }), { error: 'No such project.' });

    // Deleting is not confirmed for an agent, because nobody may be there to answer; it can be undone instead.
    await page.evaluate(() => { window.confirm = () => { window.wasAsked = true; return false; }; });
    assert.deepEqual(await run(`project.delete:${projectId}`), { ran: 'Delete project: From agent' });
    assert.equal((await call('ensemble_overview')).projects.length, 3);
    assert.equal(await page.evaluate(() => window.wasAsked), undefined);
    assert.deepEqual(await run('edit.undo'), { ran: 'Undo Delete project: From agent' });
    assert.equal((await call('ensemble_overview')).projects.length, 4);
    // The person is still asked.
    await page.locator('.nav-row', { hasText: 'Notes search' }).getByRole('button', { name: 'Delete project' }).click();
    assert.equal(await page.evaluate(() => window.wasAsked), true);
    assert.equal((await call('ensemble_overview')).projects.length, 4);

    await call('ensemble_report', { status: 'done', note: 'Two briefs written', plan: ['Add a project', 'Ask the PM', 'Read the brief'], step: 2 });
    await agent.getByText('Agent finished').waitFor();
    assert.equal(await agent.locator('li.done').count(), 3);
    assert.ok((await panel.getByRole('list', { name: 'Recent outside actions' }).getByRole('listitem').allTextContents()).includes('Ran: Undo Delete project: From agent'));

    // Collapsed, the pill still says outside control is on. Turning it off closes the door at once.
    await panel.getByRole('button', { name: 'Hide activity' }).click();
    await page.getByRole('button', { name: /^Activity: .*/ }).getByText('outside control on').waitFor();
    await page.getByRole('button', { name: /^Activity:/ }).click();
    await control.getByRole('button', { name: 'Turn off' }).click();
    await control.getByText('Off. Other programs cannot read or operate Ensemble.').waitFor();
    await assert.rejects(call('ensemble_overview'));
    assert.equal((await status()).enabled, false);
    assert.equal(await page.evaluate(() => window.outsideControl.set('yes').then(() => false, () => true)), true);
    console.log('Outside control tests passed');
  } finally { await app.close(); fs.rmSync(folder, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exit(1); });
