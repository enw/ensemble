const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../dist-electron/engineer/run.js');
const { inMemoryModel } = require('../dist-electron/local-model.js');

// The pipeline through its interface, with a fake lane, a fake sandbox and a fake model: no Docker, no Ollama.
(async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-run-test-')));
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', root, ...args], { stdio: 'ignore' });
  const commit = (message) => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qam', message);
  let verified = 0;
  let image = 'fake:image';
  const lane = {
    targets: ['src/a.txt'],
    disclosure: () => 'disclosure',
    snapshotFiles: async () => ['src/a.txt', 'notes/b.txt'],
    verify: async () => { verified++; return image; },
    maxSource: 64,
    disclosed: () => ['src/a.txt', 'notes/b.txt'],
    request: (brief, texts) => ({ system: 's', schema: {}, options: {}, input: { brief, texts } }),
    applyEdit: (source, reply) => reply.text,
    tmpfs: 'tmpfs-options',
    build: { script: 'build' },
    test: { script: 'test' },
  };
  const plan = { folder: root, target: 'src/a.txt', disclosure: 'disclosure', lane };
  let reply = { text: 'new\n' };
  const model = inMemoryModel(() => typeof reply === 'function' ? reply() : reply);
  const { requests } = model;
  let steps = [];
  let outer;
  let buildStatus = 'passed';
  // Which check, if any, fails for a given replacement; unset, only the build can fail.
  let failing;
  const sandbox = {
    hasImage: async () => true,
    run: async (input, usedImage, tmpfs, step) => {
      outer = path.dirname(input);
      assert.equal(fs.statSync(outer).mode & 0o777, 0o700);
      for (const dir of ['', 'src', 'notes']) assert.equal(fs.statSync(path.join(input, dir)).mode & 0o777, 0o755);
      assert.equal(fs.statSync(path.join(input, 'src/a.txt')).mode & 0o777, 0o644);
      const candidate = fs.readFileSync(path.join(input, 'src/a.txt'), 'utf8');
      if (!failing) assert.equal(candidate, 'new\n');
      assert.equal(fs.readFileSync(path.join(input, 'notes/b.txt'), 'utf8'), 'note\n');
      assert.deepEqual([usedImage, tmpfs], ['fake:image', 'tmpfs-options']);
      steps.push(step.script);
      const status = failing ? (failing(candidate) === step.script ? 'failed' : 'passed') : step.script === 'build' ? buildStatus : 'passed';
      return { status, exitCode: status === 'passed' ? 0 : 1, output: step.script };
    },
  };
  const attempt = (brief, overrides = {}) => run({ ...plan, ...overrides }, brief, { sandbox, model });
  try {
    fs.mkdirSync(path.join(root, 'src')); fs.mkdirSync(path.join(root, 'notes'));
    fs.writeFileSync(path.join(root, 'src/a.txt'), 'old\n');
    fs.writeFileSync(path.join(root, 'notes/b.txt'), 'note\n');
    git('init'); git('add', 'src/a.txt', 'notes/b.txt');
    commit('fixture');
    fs.writeFileSync(path.join(root, 'src/a.txt'), 'uncommitted\n');

    // Nothing is read or sent for an invalid brief, target or an apparent secret.
    await assert.rejects(attempt(' '), /Invalid brief/);
    await assert.rejects(attempt('x'.repeat(16001)), /Invalid brief/);
    await assert.rejects(attempt('change', { target: 'notes/b.txt' }), /Invalid target/);
    await assert.rejects(attempt('password = "abcdefghijk"'), /Apparent secret/);
    assert.equal(verified, 0);
    assert.equal(requests.length, 0);

    // A passing run sees committed content only, checks build then test, and cleans up.
    const result = await attempt('Change old to new.');
    assert.deepEqual(requests[0], { system: 's', schema: {}, options: {}, maxResponse: 512 * 1024, messages: [{ role: 'user', content: JSON.stringify({ brief: 'Change old to new.', texts: ['old\n', 'note\n'] }) }] });
    assert.match(result.commit, /^[a-f0-9]{40,64}$/);
    assert.equal(result.replacement, 'new\n');
    assert.equal(result.targetPath, 'src/a.txt');
    assert.match(result.diff, /--- original\n\+\+\+ edited\n/);
    assert.match(result.diff, /-old\n\+new/);
    assert.deepEqual(steps, ['build', 'test']);
    assert.deepEqual([result.build.status, result.test.status, result.attempts, 'lint' in result], ['passed', 'passed', 1, false]);
    assert.equal(verified, 2);
    assert.equal(fs.existsSync(outer), false);
    assert.equal(fs.readFileSync(path.join(root, 'src/a.txt'), 'utf8'), 'uncommitted\n');

    // A failed build skips the test.
    steps = []; buildStatus = 'failed';
    const failed = await attempt('Change old to new.');
    assert.deepEqual(steps, ['build']);
    assert.deepEqual([failed.build.status, failed.test.status, failed.test.exitCode], ['failed', 'not_run', null]);
    assert.equal(fs.existsSync(outer), false);
    buildStatus = 'passed';

    // A failed check goes back to the model with the end of its output, and the next try is checked from the start.
    lane.lint = { script: 'lint' };
    lane.request = (brief, texts, files, failure) => ({ system: 's', schema: {}, options: {}, input: { failure } });
    const tries = (...texts) => { steps = []; requests.length = 0; reply = () => ({ text: texts[requests.length - 1] }); };
    const asked = () => requests.map((request) => JSON.parse(request.messages[0].content).failure);
    failing = (text) => ({ 'one\n': 'lint', 'two\n': 'test' })[text];
    tries('one\n', 'two\n', 'three\n');
    const fixed = await attempt('Change old to new.');
    assert.deepEqual(steps, ['lint', 'lint', 'build', 'test', 'lint', 'build', 'test']);
    assert.deepEqual(asked(), [undefined, { reply: { text: 'one\n' }, replacement: 'one\n', check: 'lint', output: 'lint' }, { reply: { text: 'two\n' }, replacement: 'two\n', check: 'test', output: 'test' }]);
    assert.deepEqual([fixed.replacement, fixed.attempts, fixed.lint.status, fixed.build.status, fixed.test.status], ['three\n', 3, 'passed', 'passed', 'passed']);
    assert.match(fixed.diff, /-old\n\+three/);

    // Three tries are the limit, and a failed lint skips the build and the test.
    failing = () => 'lint';
    tries('one\n', 'two\n', 'three\n', 'four\n');
    const stuck = await attempt('Change old to new.');
    assert.equal(requests.length, 3);
    assert.deepEqual([stuck.replacement, stuck.attempts, stuck.lint.status, stuck.build.status, stuck.test.status], ['three\n', 3, 'failed', 'not_run', 'not_run']);

    // A reply that cannot be used, or that repeats the change that just failed, is told to the model like a failed check and does not lose the result before it.
    tries('one\n', 'one\n', ' \n');
    const repeated = await attempt('Change old to new.');
    assert.deepEqual([repeated.replacement, repeated.attempts, requests.length, steps.length], ['one\n', 3, 3, 1]);
    assert.deepEqual(asked().slice(1).map((failure) => [failure.check, failure.output]), [['lint', 'lint'], ['reply', 'This is the same change that already failed its checks; make a different one.']]);
    failing = () => undefined;
    tries(' \n', 'two\n');
    assert.deepEqual([(await attempt('Change old to new.')).replacement, requests.length, asked()[1].check, asked()[1].output], ['two\n', 2, 'reply', 'Invalid replacement.']);
    failing = () => 'lint';
    const plainRun = sandbox.run;
    sandbox.run = async (...args) => ({ ...await plainRun(...args), output: 'password = "abcdefghijk"' });
    tries('one\n', 'two\n');
    assert.deepEqual([(await attempt('Change old to new.')).attempts, requests.length], [1, 1]);
    sandbox.run = plainRun;
    failing = undefined; delete lane.lint; reply = { text: 'new\n' };
    lane.request = (brief, texts) => ({ system: 's', schema: {}, options: {}, input: { brief, texts } });

    // Unusable replacements never reach the sandbox.
    steps = [];
    reply = { text: ' \n' };
    await assert.rejects(attempt('Change old to new.'), /Invalid replacement/);
    reply = { text: 'x'.repeat(128 * 1024 + 1) };
    await assert.rejects(attempt('Change old to new.'), /Invalid replacement/);
    reply = { text: 'new\n' };
    assert.deepEqual(steps, []);

    // Verification that changes its answer mid-run stops before any check.
    lane.verify = async () => `fake:${++verified}`;
    await assert.rejects(attempt('Change old to new.'), /changed during the run/);
    assert.deepEqual(steps, []);
    lane.verify = async () => image;

    // A source larger than the lane allows, or containing a secret, is never sent.
    requests.length = 0;
    fs.writeFileSync(path.join(root, 'src/a.txt'), `${'x'.repeat(80)}\n`);
    commit('large');
    await assert.rejects(attempt('Change old to new.'), /too large/);
    fs.writeFileSync(path.join(root, 'notes/b.txt'), 'token: "abcdefghijkl"\n');
    fs.writeFileSync(path.join(root, 'src/a.txt'), 'old\n');
    commit('secret');
    await assert.rejects(attempt('Change old to new.'), /Apparent secret/);
    assert.equal(requests.length, 0);

    // A lane-level message replaces snapshot errors when the lane asks for it.
    lane.unsupported = 'Unsupported project.';
    lane.snapshotFiles = async () => ['src/missing.txt'];
    await assert.rejects(attempt('Change old to new.'), /^Error: Unsupported project\.$/);
    console.log('Engineer run tests passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
