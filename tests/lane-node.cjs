const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { plan, run, targets } = require('../dist-electron/engineer/run.js');
const { inMemoryModel } = require('../dist-electron/local-model.js');
const { nodeLane } = require('../dist-electron/engineer/lanes/node.js');
const { dockerSandbox, macSandbox, macSandboxWith } = require('../dist-electron/engineer/sandbox.js');

// The Node lane end to end inside the macOS sandbox, with a fake model, and the sandbox's confinement on its own.
(async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-node-lane-test-')));
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', root, ...args], { stdio: 'ignore' });
  const commit = (message) => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message);
  const trustedRoot = path.resolve(__dirname, '..');
  let replacement = "module.exports = 'new';\n";
  const model = inMemoryModel(() => ({ replacement }));
  const { requests } = model;
  const threeFileLane = nodeLane(['package.json', 'src/index.js', 'test/index.js']);
  try {
    const edit = (source, reply) => threeFileLane.applyEdit(source, reply, 'src/index.js');
    await assert.rejects(edit('a', { replacement: 'a' }), /no change/i);
    await assert.rejects(edit('a', { replacement: 'b', extra: 1 }), /Invalid model response/);
    await assert.rejects(edit('a', { replacement: 1 }), /Invalid model response/);
    await assert.rejects(edit('a', ['b']), /Invalid model response/);
    assert.equal(await edit('a', { replacement: 'b' }), 'b');

    // A long target is edited by its definitions: each named one is swapped for its replacement and the rest kept byte for byte.
    const filler = Array.from({ length: 80 }, (_, index) => `// line ${index}`).join('\n');
    const long = `'use strict';\n${filler}\n\n/** One. */\nfunction one() {\n  return 1;\n}\n\nfunction two() {\n  return 2;\n}\n\nmodule.exports = { one, two };\n`;
    const asked = await threeFileLane.request('brief', [long, 'tests', '{}'], ['src/index.js', 'test/index.js', 'package.json']);
    assert.deepEqual(asked.input.symbols, ['function one (83-86)', 'function two (88-90)', 'module.exports (92)']);
    assert.deepEqual(asked.schema.properties.edits.items.properties.symbol.enum, ['one', 'two', 'module.exports', '(whole file)']);
    assert.match(asked.system, /replacing up to 3 of its definitions/);
    assert.equal(
      await edit(long, { edits: [{ symbol: 'module.exports', replacement: 'module.exports = { one, two, three };' }, { symbol: 'two', replacement: 'function two() {\n  return 22;\n}\n\nfunction three() {\n  return 3;\n}\n' }] }),
      long.replace('return 2;\n}', 'return 22;\n}\n\nfunction three() {\n  return 3;\n}').replace('{ one, two }', '{ one, two, three }'));
    assert.equal(await edit(long, { edits: [{ symbol: 'one', replacement: 'const one = () => 1;' }] }), long.replace('/** One. */\nfunction one() {\n  return 1;\n}', 'const one = () => 1;'));
    assert.equal(await edit(long, { edits: [{ symbol: '(whole file)', replacement: 'everything\n' }] }), 'everything\n');
    for (const bad of [{ replacement: 'x' }, { edits: [] }, { edits: [{ symbol: 'nine', replacement: 'x' }] }, { edits: [{ symbol: 'one', replacement: 1 }] }, { edits: [{ symbol: 'one', replacement: 'x', more: 1 }] }, { edits: Array(4).fill({ symbol: 'one', replacement: 'x' }) }]) {
      await assert.rejects(edit(long, bad), /Invalid model response/, JSON.stringify(bad));
    }
    await assert.rejects(edit(long, { edits: [{ symbol: 'one', replacement: 'x' }, { symbol: 'one', replacement: 'y' }] }), /different symbol/);
    await assert.rejects(edit(long, { edits: [{ symbol: 'one', replacement: 'x' }, { symbol: '(whole file)', replacement: 'y' }] }), /only edit/);
    await assert.rejects(edit(long, { edits: [{ symbol: 'two', replacement: 'function two() {\n  return 2;\n}' }] }), /no change/i);
    // A short target, or one that does not parse, is still replaced whole.
    assert.equal((await threeFileLane.request('brief', ['function a() {}\nfunction b() {}\n', 'tests', '{}'], ['src/index.js', 'test/index.js', 'package.json'])).input.symbols, undefined);
    assert.equal(await edit(`${long}function ( {`, { replacement: 'b' }), 'b');

    // What the Engineer may replace is every committed source file directly inside src, the index first.
    assert.deepEqual(nodeLane(['README.md', 'src/b.js', 'src/index.mjs', 'src/deep/c.js', 'src/style.css', 'test/a.js', 'lib/x.js']).targets, ['src/index.mjs', 'src/b.js']);
    assert.deepEqual(nodeLane(['package.json']).targets, []);

    await fs.mkdir(path.join(root, 'src')); await fs.mkdir(path.join(root, 'test'));
    // The build tries to write to the read-only input and leaves a marker the test must not see.
    const build = 'node -e "require(\'fs\').writeFileSync(\'build-marker\', \'x\'); try { require(\'fs\').writeFileSync(\'/input/package.json\', \'x\'); process.exit(1) } catch {}"';
    const pkg = JSON.stringify({ scripts: { build, test: 'node test/index.js' } });
    await fs.writeFile(path.join(root, 'package.json'), pkg);
    await fs.writeFile(path.join(root, 'src/index.js'), "module.exports = 'old';\n");
    await fs.writeFile(path.join(root, 'src/helper.js'), "module.exports = 'helper';\n");
    await fs.writeFile(path.join(root, 'README.md'), 'A project with more than three files.\n');
    await fs.writeFile(path.join(root, 'logo.png'), Buffer.from([0, 1, 2]));
    const tests = "if (require('fs').existsSync('build-marker') || require('../src/index.js') !== 'new' || require('../src/helper.js') !== 'helper' || !require('fs').existsSync('README.md') || process.getuid() === 0) process.exit(1);\n";
    await fs.writeFile(path.join(root, 'test/index.js'), tests);
    git('init'); git('add', '--all'); commit('fixture');
    await fs.writeFile(path.join(root, 'src/index.js'), 'uncommitted\n');

    assert.deepEqual(await targets(root, trustedRoot), ['src/index.js', 'src/helper.js']);
    await assert.rejects(plan(root, 'test/index.js', trustedRoot), /Invalid target/);
    await assert.rejects(plan(root, undefined, trustedRoot), /Invalid target/);
    const planned = await plan(root, 'src/index.js', trustedRoot);
    assert.match(planned.disclosure, /target \(src\/index\.js\), tests \(test\/index\.js\) and package\.json will be sent to local Ollama.*If a check fails.*up to 3 in all/);

    // The model sees the target, the tests and package.json; the whole committed project is there for the checks.
    const result = await run(planned, 'Change old to new.', { model });
    assert.deepEqual(JSON.parse(requests[0].messages[0].content), { brief: 'Change old to new.', target: 'src/index.js', source: "module.exports = 'old';\n", context: [{ path: 'test/index.js', text: tests }, { path: 'package.json', text: pkg }] });
    assert.equal(result.replacement, replacement);
    assert.match(result.diff, /-module\.exports = 'old';\n\+module\.exports = 'new';/);
    assert.equal(result.lint.status, 'passed', result.lint.output);
    assert.equal(result.build.status, 'passed', result.build.output);
    assert.equal(result.test.status, 'passed', result.test.output);
    assert.equal(await fs.readFile(path.join(root, 'src/index.js'), 'utf8'), 'uncommitted\n');

    // When Docker cannot run a container at all (the renderer lane's sandbox), that is an error, not a failed check to send back to the model.
    await assert.rejects(dockerSandbox.run(root, 'ensemble-no-such-image:missing', 'rw,size=16m', { script: 'true' }), /Docker could not run the check/);

    // The macOS sandbox: checks run, and everything a check should not reach is refused.
    const probe = path.join(os.homedir(), `.ensemble-sandbox-probe-${process.pid}`);
    const outside = path.join(os.tmpdir(), `ensemble-sandbox-written-${process.pid}`);
    await fs.writeFile(probe, 'private');
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-sandbox-project-'));
    await fs.writeFile(path.join(project, 'package.json'), JSON.stringify({ scripts: { test: 'node check.js' } }));
    await fs.writeFile(path.join(project, 'check.js'), "console.log('checked');\n");
    try {
      const checkIn = (script, sandbox = macSandbox) => sandbox.run(project, '', '', { script });
      { const ran = await checkIn('npm test'); assert.deepEqual([ran.status, ran.output.trim()], ['passed', 'checked'], ran.output); }
      assert.equal((await checkIn('echo hi > out.txt && cat out.txt')).output.trim(), 'hi');
      assert.equal((await checkIn('npm run nothing-named-this')).status, 'failed');
      const refused = async (script) => { const result = await checkIn(script); assert.equal(result.status, 'failed', `${script}: ${result.output}`); };
      await refused(`cat ${probe}`);
      await refused(`ls ${os.homedir()}`);
      await refused(`echo x > ${outside}`);
      await refused(`node -e "require('net').connect(443, '1.1.1.1').on('connect', () => process.exit(0)).on('error', () => process.exit(1))"`);
      await assert.rejects(fs.access(outside));
      // A check that never ends is stopped, and so is everything it started.
      const stopped = await checkIn('sleep 30 & while true; do :; done', macSandboxWith(1500));
      assert.deepEqual([stopped.status, stopped.exitCode, /Stopped after/.test(stopped.output)], ['failed', null, true]);
    } finally { await fs.rm(probe, { force: true }); await fs.rm(project, { recursive: true, force: true }); }

    // A failing test fails the run, and a project with no build script simply has nothing to build.
    replacement = "module.exports = 'wrong';\n";
    const failed = await run(planned, 'Change old to new.', { model });
    // The fake model repeats itself, so the two further tries are refused without being checked, and are still counted.
    assert.deepEqual([failed.build.status, failed.test.status, failed.attempts], ['passed', 'failed', 3]);

    // A replacement that does not parse fails the lint before anything runs, and the model is told why and tries again.
    const broken = "module.exports = 'new;\n";
    const replies = [broken, "module.exports = 'new';\n"];
    const retried = inMemoryModel(() => ({ replacement: replies.shift() }));
    const mended = await run(planned, 'Change old to new.', { model: retried });
    const { failed: told } = JSON.parse(retried.requests[1].messages[0].content);
    assert.deepEqual([told.replacement, told.check], [broken, 'lint']);
    assert.match(told.output, /SyntaxError/);
    assert.deepEqual([mended.attempts, mended.lint.status, mended.test.status], [2, 'passed', 'passed'], mended.lint.output);

    // A long target is edited by symbol end to end: the model's two edits become one checked file.
    const filled = `${Array.from({ length: 90 }, (_, index) => `// line ${index}`).join("\n")}\n\nfunction value() {\n  return 'old';\n}\n\nmodule.exports = 'old';\n`;
    await fs.writeFile(path.join(root, 'src/index.js'), filled); git('add', 'src/index.js'); commit('long target');
    const bySymbol = inMemoryModel(() => ({ edits: [{ symbol: 'module.exports', replacement: 'module.exports = value();' }, { symbol: 'value', replacement: "function value() {\n  return 'new';\n}" }] }));
    const edited = await run(await plan(root, 'src/index.js', trustedRoot), 'Change old to new.', { model: bySymbol });
    assert.equal(edited.replacement, filled.replace("return 'old'", "return 'new'").replace("module.exports = 'old'", 'module.exports = value()'));
    assert.deepEqual([edited.lint.status, edited.build.status, edited.test.status, edited.attempts], ['passed', 'passed', 'passed', 1], edited.test.output);
    await fs.writeFile(path.join(root, 'src/index.js'), "module.exports = 'old';\n"); git('add', 'src/index.js'); commit('short target');

    // The project's own lint and typecheck scripts run with the lint, when it has them.
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { lint: 'echo linted', typecheck: 'echo typed && exit 3', test: 'true' } })); git('add', 'package.json'); commit('lint scripts');
    const linted = await run(await plan(root, 'src/index.js', trustedRoot), 'Change old to new.', { model });
    assert.match(linted.lint.output, /linted[^]*typed/);
    assert.deepEqual([linted.lint.status, linted.build.status, linted.attempts], ['failed', 'not_run', 3]);
    replacement = "module.exports = 'new';\n";
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: "node -e \"if (require('./src/index.js') !== 'new') process.exit(1)\"" } })); git('add', 'package.json'); commit('no build script');
    const unbuilt = await run(await plan(root, 'src/index.js', trustedRoot), 'Change old to new.', { model });
    assert.deepEqual([unbuilt.build.status, unbuilt.test.status], ['passed', 'passed'], unbuilt.build.output + unbuilt.test.output);

    // The starter project Ensemble creates in an empty folder is one the Engineer can change straight away.
    const { setUp } = require('../dist-electron/setup.js');
    const started = path.join(root, 'started');
    await fs.mkdir(started);
    await setUp(started, { kind: 'empty' });
    const fresh = await run(await plan(started, 'src/index.js', trustedRoot), 'Say hi.', { model: inMemoryModel(() => ({ replacement: "module.exports = { main: () => 'hi' };\n" })) });
    assert.deepEqual([fresh.build.status, fresh.test.status], ['passed', 'passed'], fresh.build.output + fresh.test.output);
    await fs.rm(started, { recursive: true, force: true });

    // Unsupported shapes are refused before any model request.
    requests.length = 0;
    const unsupported = async (change) => { await change(); await assert.rejects(run(planned, 'Change old to new.', { model }), /Unsupported project/); };
    await unsupported(async () => { await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: {}, scripts: { build: 'true', test: 'true' } })); git('add', 'package.json'); commit('dependencies'); });
    await unsupported(async () => { await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'true' } })); git('add', 'package.json'); commit('no test script'); });
    await unsupported(async () => { await fs.writeFile(path.join(root, 'package.json'), pkg); git('rm', '-q', 'test/index.js'); await fs.mkdir(path.join(root, 'test'), { recursive: true }); await fs.symlink('../src/index.js', path.join(root, 'test/index.js')); git('add', '--all'); commit('symlink'); });
    await unsupported(async () => { git('rm', '-q', 'test/index.js', 'src/index.js'); commit('target gone'); });
    assert.equal(requests.length, 0);
    console.log('Node lane and sandbox checks passed');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
