const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const { askLocalModel, inMemoryModel } = require('../dist-electron/local-model.js');
const { askPM } = require('../dist-electron/pm.js');

// The only test that replaces http.request: it covers the loopback adapter's own rules. Nothing binds a port or contacts Ollama.
(async () => {
  const realRequest = http.request;
  const realSetTimeout = globalThis.setTimeout;
  let sent;
  let respond;
  let timeout;
  http.request = (options, callback) => {
    const req = new EventEmitter();
    req.destroy = (error) => { req.emit('error', error); req.emit('close'); };
    req.end = (body) => {
      sent = { options, body: JSON.parse(body) };
      const res = new EventEmitter();
      res.resume = () => {};
      respond(res, () => callback(res), () => req.emit('close'));
    };
    return req;
  };
  const request = { system: 'system prompt', messages: [{ role: 'user', content: 'hello' }], schema: { type: 'object' }, options: { temperature: 0.2 }, maxResponse: 1024 };
  const envelope = (content) => Buffer.from(JSON.stringify({ message: { content } }));
  const body = (...chunks) => (res, deliver, close) => { res.statusCode = 200; deliver(); for (const chunk of chunks) res.emit('data', chunk); res.emit('end'); close(); };
  try {
    // One fixed endpoint and model; the reply is the parsed JSON content.
    respond = body(envelope('{"answer":42}'));
    assert.deepEqual(await askLocalModel(request), { answer: 42 });
    assert.deepEqual([sent.options.hostname, sent.options.port, sent.options.path, sent.options.method, sent.options.agent], ['127.0.0.1', 11434, '/api/chat', 'POST', false]);
    assert.deepEqual(sent.body, {
      model: 'qwen3.5:4b', stream: false, think: false, format: { type: 'object' }, options: { temperature: 0.2 },
      messages: [{ role: 'system', content: 'system prompt' }, { role: 'user', content: 'hello' }],
    });

    // Anything but a 200 with a JSON string in the expected envelope is refused.
    respond = (res, deliver, close) => { res.statusCode = 500; deliver(); close(); };
    await assert.rejects(askLocalModel(request), /HTTP 500/);
    respond = body(Buffer.from('not json'));
    await assert.rejects(askLocalModel(request), /Invalid model response/);
    respond = body(Buffer.from(JSON.stringify({ message: { content: { answer: 42 } } })));
    await assert.rejects(askLocalModel(request), /Invalid model response/);
    respond = body(envelope('not json'));
    await assert.rejects(askLocalModel(request), /Invalid model response/);

    // The caller's size cap applies to the whole response body.
    respond = body(envelope(JSON.stringify({ answer: 'x'.repeat(2048) })));
    await assert.rejects(askLocalModel(request), /too large/);
    assert.deepEqual(await askLocalModel({ ...request, maxResponse: 4096 }), { answer: 'x'.repeat(2048) });

    // An interrupted or silent model fails instead of hanging.
    respond = (res, deliver, close) => { res.statusCode = 200; deliver(); res.emit('aborted'); close(); };
    await assert.rejects(askLocalModel(request), /interrupted/);
    globalThis.setTimeout = (callback, ms) => { timeout = { callback, ms }; return realSetTimeout(() => {}, 0); };
    respond = () => {};
    const silent = askLocalModel(request);
    globalThis.setTimeout = realSetTimeout;
    assert.equal(timeout.ms, 120000);
    timeout.callback();
    await assert.rejects(silent, /timed out/);
  } finally {
    http.request = realRequest;
    globalThis.setTimeout = realSetTimeout;
  }

  // The PM sends its turns unchanged and validates whatever the model returns.
  const question = { kind: 'question', text: 'Which users?', title: '', changes: '', staysSame: '', checks: '', userReplies: ['Everyone', 'Admins', 'Not sure'] };
  const model = inMemoryModel(() => question);
  const turns = [{ role: 'user', content: 'Add sorting' }];
  assert.deepEqual(await askPM(turns, model), { kind: 'question', text: 'Which users?', suggestions: question.userReplies });
  assert.deepEqual(model.requests[0].messages, turns);
  assert.equal(model.requests[0].maxResponse, 64 * 1024);
  assert.deepEqual(model.requests[0].options, { num_predict: 1000, temperature: 0.2 });
  await assert.rejects(askPM(turns, inMemoryModel(() => ({ kind: 'question' }))), /Invalid model response/);
  await assert.rejects(askPM(turns, inMemoryModel(() => ({ ...question, kind: 'brief' }))), /Incomplete model brief/);
  console.log('Local model tests passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
