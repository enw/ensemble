// The outside-control server on its own: the MCP protocol, the token, and exact argument checks. No Electron.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { outsideControl, DEFAULT_PORT } = require('../dist-electron/outside-control.js');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-outside-'));
  const file = path.join(dir, 'outside-control.json');
  const asked = [];
  let working = 2;
  const ask = async (kind, payload) => {
    asked.push([kind, payload]);
    if (kind === 'overview') return { working: working-- > 0, projects: [] };
    if (kind === 'run' && payload.commandId === 'missing') throw new Error('No such command right now.');
    return { ok: kind };
  };
  const control = outsideControl(file, ask);
  try {
    // Off until turned on, and nothing listens.
    assert.deepEqual(await control.status(), { enabled: false, error: undefined });
    await control.resume();
    assert.equal((await control.status()).url, undefined);
    await control.set(true);
    const { url, token } = await control.status();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);

    const post = (body, headers = {}, target = url, method = 'POST') => new Promise((resolve, reject) => {
      const request = http.request(target, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers } }, (response) => {
        let text = ''; response.on('data', (chunk) => { text += chunk; }); response.on('end', () => resolve({ status: response.statusCode, body: text ? JSON.parse(text) : undefined }));
      });
      request.on('error', reject); request.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
    let id = 0;
    const rpc = async (method, params) => (await post({ jsonrpc: '2.0', id: ++id, method, params })).body;
    const call = async (name, args) => { const { result } = await rpc('tools/call', { name, arguments: args }); return { error: !!result.isError, value: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) }; };

    // Only a loopback caller with the token gets in; a browser page, which sends an Origin, never does.
    assert.equal((await post({}, { Authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await post({}, { Authorization: `Bearer ${token}x` })).status, 401);
    assert.equal((await post({}, { Authorization: '' })).status, 401);
    assert.equal((await post({}, { Origin: 'http://127.0.0.1' })).status, 403);
    assert.equal((await post({}, { Host: 'attacker.example' })).status, 403);
    assert.equal((await post({}, {}, url.replace('/mcp', '/other'))).status, 404);
    assert.equal((await post('', {}, url, 'GET')).status, 405);
    assert.equal((await post('{not json')).status, 400);
    assert.equal((await post('x'.repeat(70 * 1024))).status, 413);

    // The protocol: initialize, a notification, ping, the tool list, unknown methods.
    const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.protocolVersion, '2025-03-26');
    assert.deepEqual(init.result.capabilities, { tools: {} });
    assert.equal(init.result.serverInfo.name, 'ensemble');
    assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-06-18');
    assert.deepEqual(await post({ jsonrpc: '2.0', method: 'notifications/initialized' }), { status: 202, body: undefined });
    assert.deepEqual((await rpc('ping')).result, {});
    const tools = (await rpc('tools/list')).result.tools;
    assert.deepEqual(tools.map((tool) => tool.name), ['ensemble_overview', 'ensemble_project', 'ensemble_commands', 'ensemble_run', 'ensemble_wait', 'ensemble_report']);
    for (const tool of tools) { assert.ok(tool.description.length > 40); assert.equal(tool.inputSchema.type, 'object'); assert.equal(tool.inputSchema.additionalProperties, false); }
    assert.equal((await rpc('resources/list')).error.code, -32601);
    assert.equal((await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).body.error.code, -32600);

    // Each tool puts one question to the window, with exactly the arguments it allows.
    asked.length = 0;
    assert.deepEqual((await call('ensemble_commands')).value, { ok: 'commands' });
    assert.deepEqual((await call('ensemble_project', { projectId: 'live' })).value, { ok: 'project' });
    assert.deepEqual((await call('ensemble_run', { commandId: 'message.send', input: 'Hello' })).value, { ok: 'run' });
    assert.deepEqual((await call('ensemble_report', { status: 'working', note: 'Reading', plan: ['Look', 'Act'], step: 0 })).value, { ok: 'report' });
    assert.deepEqual(asked, [['commands', undefined], ['project', 'live'], ['run', { commandId: 'message.send', input: 'Hello' }], ['report', { status: 'working', note: 'Reading', plan: ['Look', 'Act'], step: 0 }]]);
    // What the window refuses comes back as a tool error, not a protocol error.
    assert.deepEqual(await call('ensemble_run', { commandId: 'missing' }), { error: true, value: 'No such command right now.' });
    for (const [name, args] of [
      ['ensemble_overview', { extra: 1 }], ['ensemble_project', {}], ['ensemble_project', { projectId: 7 }], ['ensemble_run', {}], ['ensemble_run', { commandId: 'a', input: 'x'.repeat(4001) }],
      ['ensemble_run', { commandId: 'a', other: 1 }], ['ensemble_wait', { timeoutSeconds: 0 }], ['ensemble_wait', { timeoutSeconds: 121 }], ['ensemble_report', {}], ['ensemble_report', { status: 'busy' }],
      ['ensemble_report', { status: 'working', plan: Array(13).fill('x') }], ['ensemble_report', { status: 'working', step: -1 }], ['ensemble_nothing', {}], ['ensemble_overview', []],
    ]) assert.equal((await call(name, args)).error, true, `${name} ${JSON.stringify(args)}`);
    // Waiting asks again until nothing is working.
    asked.length = 0; working = 2;
    assert.equal((await call('ensemble_wait', { timeoutSeconds: 5 })).value.working, false);
    assert.equal(asked.length, 3);

    // The choice is remembered; turning it off stops listening and retires the token.
    const again = outsideControl(file, ask);
    await again.resume();
    const resumed = await again.status();
    assert.equal(resumed.token, token);
    assert.notEqual(resumed.url, url, 'the usual port is taken by the first server, so a free one is used');
    await again.stop();
    await control.set(false);
    assert.deepEqual(await control.status(), { enabled: false, error: undefined });
    await assert.rejects(post({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    assert.notEqual(JSON.parse(fs.readFileSync(file, 'utf8')).token, token);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).port, DEFAULT_PORT);
    console.log('Outside control server tests passed');
  } finally { await control.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exit(1); });
