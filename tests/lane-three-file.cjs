const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { plan, run, targets } = require('../dist-electron/engineer/run.js');
const { inMemoryModel } = require('../dist-electron/local-model.js');
const { threeFileLane } = require('../dist-electron/engineer/lanes/three-file.js');

// The three-file lane end to end against real Docker (node:26-bookworm-slim), with a fake model.
(async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-three-file-test-')));
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', root, ...args], { stdio: 'ignore' });
  const commit = (message) => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message);
  const trustedRoot = path.resolve(__dirname, '..');
  let replacement = "module.exports = 'new';\n";
  const model = inMemoryModel(() => ({ replacement }));
  const { requests } = model;
  try {
    assert.throws(() => threeFileLane.applyEdit('a', { replacement: 'a' }), /no change/i);
    assert.throws(() => threeFileLane.applyEdit('a', { replacement: 'b', extra: 1 }), /Invalid model response/);
    assert.throws(() => threeFileLane.applyEdit('a', { replacement: 1 }), /Invalid model response/);
    assert.throws(() => threeFileLane.applyEdit('a', ['b']), /Invalid model response/);
    assert.equal(threeFileLane.applyEdit('a', { replacement: 'b' }), 'b');

    await fs.mkdir(path.join(root, 'src')); await fs.mkdir(path.join(root, 'test'));
    // The build tries to write to the read-only input and leaves a marker the test must not see.
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node -e "require(\'fs\').writeFileSync(\'build-marker\', \'x\'); try { require(\'fs\').writeFileSync(\'/input/package.json\', \'x\'); process.exit(1) } catch {}"', test: 'node test/index.js' } }));
    await fs.writeFile(path.join(root, 'src/index.js'), "module.exports = 'old';\n");
    await fs.writeFile(path.join(root, 'test/index.js'), "if (require('fs').existsSync('build-marker') || require('../src/index.js') !== 'new' || process.getuid() === 0) process.exit(1);\n");
    git('init'); git('add', 'package.json', 'src/index.js', 'test/index.js'); commit('fixture');
    await fs.writeFile(path.join(root, 'src/index.js'), 'uncommitted\n');

    assert.deepEqual(await targets(root, trustedRoot), ['src/index.js']);
    await assert.rejects(plan(root, 'test/index.js', trustedRoot), /Invalid target/);
    await assert.rejects(plan(root, undefined, trustedRoot), /Invalid target/);
    const planned = await plan(root, 'src/index.js', trustedRoot);
    assert.match(planned.disclosure, /src\/index\.js.*test\/index\.js.*sent to local Ollama/);

    const result = await run(planned, 'Change old to new.', { model });
    assert.deepEqual(JSON.parse(requests[0].messages[0].content), { brief: 'Change old to new.', source: "module.exports = 'old';\n", tests: await fs.readFile(path.join(root, 'test/index.js'), 'utf8') });
    assert.equal(result.replacement, replacement);
    assert.match(result.diff, /-module\.exports = 'old';\n\+module\.exports = 'new';/);
    assert.equal(result.build.status, 'passed', result.build.output);
    assert.equal(result.test.status, 'passed', result.test.output);
    assert.equal(await fs.readFile(path.join(root, 'src/index.js'), 'utf8'), 'uncommitted\n');

    // Unsupported shapes are refused before any model request.
    requests.length = 0;
    const unsupported = async (change) => { await change(); await assert.rejects(run(planned, 'Change old to new.', { model }), /Unsupported project/); };
    await unsupported(async () => { await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: {}, scripts: { build: 'true', test: 'true' } })); git('add', 'package.json'); commit('dependencies'); });
    await unsupported(async () => { await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'true' } })); git('add', 'package.json'); commit('no test script'); });
    await unsupported(async () => { await fs.writeFile(path.join(root, 'extra'), 'extra'); git('add', 'extra'); commit('extra'); });
    await unsupported(async () => { git('rm', '-q', 'extra', 'test/index.js'); await fs.mkdir(path.join(root, 'test'), { recursive: true }); await fs.symlink('../src/index.js', path.join(root, 'test/index.js')); git('add', 'test/index.js'); commit('symlink'); });
    assert.equal(requests.length, 0);
    console.log('Three-file lane and Docker checks passed');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
