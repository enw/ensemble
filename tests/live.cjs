const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { validateTurns, validateReply } = require('../dist-electron/pm.js');

assert.throws(() => validateTurns([{ role: 'user', content: 'x'.repeat(4001) }]));
assert.throws(() => validateTurns([{ role: 'assistant', content: 'x' }]));
assert.throws(() => validateReply({ kind: 'brief', text: 'x' }));
assert.throws(() => validateReply({ kind: 'question', text: '', title: '', changes: '', staysSame: '', checks: '' }));
assert.deepEqual(validateReply({ kind: 'question', text: 'Which users?', title: '', changes: '', staysSame: '', checks: '' }), { kind: 'question', text: 'Which users?' });

(async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-private-marker-')));
  const app = await electron.launch({ args: [path.join(__dirname, '..')] });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    // Test-only in-process transport injection: never binds a port or contacts Ollama.
    await app.evaluate(() => {
      const http = process.getBuiltinModule('node:http');
      const { EventEmitter } = process.getBuiltinModule('node:events');
      let count = 0;
      globalThis.pmTestRequests = [];
      http.request = (options, callback) => {
        if (options.hostname !== '127.0.0.1' || options.port !== 11434 || options.path !== '/api/chat') throw new Error('Unexpected endpoint');
        const req = new EventEmitter();
        req.destroy = (error) => { req.emit('error', error); req.emit('close'); };
        req.end = (body) => {
          const request = JSON.parse(body);
          globalThis.pmTestRequests.push(request.messages);
          if (request.model !== 'qwen3.5:4b' || request.stream !== false || request.think !== false || request.options.temperature !== 0.2) throw new Error('Unexpected request');
          globalThis.pmTestPrompt = request.messages[0].content;
          count++;
          setTimeout(() => {
            const res = new EventEmitter();
            res.statusCode = count === 1 ? 500 : 200;
            res.resume = () => { req.emit('close'); };
            callback(res);
            if (res.statusCode !== 200) return;
            const reply = { kind: 'brief', text: `Draft ${count}`, title: `Revision ${count}`, changes: 'Add sorting', staysSame: 'Keep search', checks: 'Test sorting' };
            res.emit('data', Buffer.from(JSON.stringify({ message: { content: JSON.stringify(reply) } })));
            res.emit('end'); req.emit('close');
          }, 100);
        };
        return req;
      };
    });
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, root);
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await page.getByText(root, { exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => {
      try { await window.localPM.ask([{ role: 'user', content: 'x'.repeat(4001) }]); return false; }
      catch { return true; }
    }), true);
    const message = page.getByLabel('Your message');
    await message.fill('Please add sorting');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText('Draft 2', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open brief' }).click();
    await page.getByText('Revision 2', { exact: true }).waitFor();
    await message.fill('Also support reverse order');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByText('Draft 3', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open brief' }).last().click();
    await page.getByText('Revision 3', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open brief' }).first().click();
    await page.getByText('Revision 2', { exact: true }).waitFor();
    await page.getByRole('button', { name: /My workspace/ }).click();
    await page.getByRole('button', { name: 'Proposal: Revision 3', exact: true }).click();
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Revision 3' }).count(), 1);
    await page.getByRole('button', { name: 'Close Proposal: Revision 3' }).click();
    assert.equal(await page.locator('.canvas').getByRole('heading', { name: 'Revision 2' }).count(), 1);
    await page.getByRole('button', { name: 'Notes search' }).click();
    assert.equal(await page.getByRole('button', { name: 'Proposal: Revision 2', exact: true }).count(), 0);
    assert.equal(await page.getByText('Revision 2', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Start fresh' }).count(), 0);
    await page.getByRole('button', { name: 'Live PM' }).click();
    await page.getByText('Revision 2', { exact: true }).waitFor();
    await message.fill('Draft to discard');
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('button', { name: 'Start fresh' }).click();
    assert.equal(await message.inputValue(), 'Draft to discard');
    await page.getByText('Revision 2', { exact: true }).waitFor();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Start fresh' }).click();
    assert.equal(await message.inputValue(), '');
    assert.equal(await page.getByRole('button', { name: 'Proposal: Revision 2', exact: true }).count(), 0);
    assert.equal(await page.getByText('Revision 2', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Please add sorting', { exact: true }).count(), 0);
    await message.fill('New trial');
    await page.getByRole('button', { name: 'Send message' }).click();
    assert.equal(await page.getByRole('button', { name: 'Start fresh' }).isDisabled(), true);
    await page.getByText('Draft 4', { exact: true }).waitFor();
    const requests = await app.evaluate(() => globalThis.pmTestRequests);
    assert.doesNotMatch(JSON.stringify(requests), /ensemble-private-marker-/);
    const prompt = await app.evaluate(() => globalThis.pmTestPrompt);
    assert.match(prompt, /desired behavior is unknown or vague.*kind question/);
    assert.match(prompt, /Only return kind brief when the concrete change is known/);
    assert.match(prompt, /one sentence pointing to the draft, without repeating its scope/);
    assert.match(prompt, /phrase checks as observable outcomes/);
    assert.deepEqual(requests[3].slice(1), [{ role: 'user', content: 'New trial' }]);
    console.log('Live PM IPC test passed');
  } finally { await app.close(); await fs.rm(root, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
