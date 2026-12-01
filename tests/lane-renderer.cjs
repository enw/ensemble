const assert = require('node:assert/strict');
const { mkdtemp, cp, readFile, writeFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { plan, run, targets } = require('../dist-electron/engineer/run.js');
const { rendererLane, rendererImageId } = require('../dist-electron/engineer/lanes/renderer.js');

// Renderer lane rules that need neither Docker nor a model.
(async () => {
  const root = path.resolve(__dirname, '..');
  const temp = await mkdtemp(path.join(os.tmpdir(), 'renderer-metadata-'));
  try {
    const edit = rendererLane.applyEdit;
    assert.equal(edit('one two three', { oldText: 'two', newText: 'four' }), 'one four three');
    assert.throws(() => edit('a a', { oldText: 'a', newText: 'b' }), /exactly once/);
    assert.throws(() => edit('abc', { oldText: 'z', newText: 'b' }), /exactly once/);
    assert.throws(() => edit('abc', { oldText: 'a', newText: 'a' }), /unchanged/);
    assert.throws(() => edit('abc', { oldText: 'a', newText: '\0' }), /Invalid/);
    assert.throws(() => edit('abc', { oldText: 'a', newText: 'b', extra: 1 }), /Invalid/);
    assert.throws(() => edit('abc', { oldText: 'a', newText: 'x'.repeat(131073) }), /Invalid/);

    // The running checkout selects this lane; only allowlisted renderer files are targets.
    assert.deepEqual(await targets(root, root), rendererLane.targets);
    assert.ok(rendererLane.targets.every((target) => /^src\/[^/]+$/.test(target)));
    await assert.rejects(plan(root, '../package.json', root), /Invalid target/);
    await assert.rejects(plan(root, 'electron/main.ts', root), /Invalid target/);
    const planned = await plan(root, 'src/WorkspacePanel.tsx', root);
    assert.match(planned.disclosure, /committed src\/WorkspacePanel\.tsx.*local Ollama/);
    await assert.rejects(run(planned, ''), /Invalid brief/);

    // The snapshot carries every committed main-process file, so both TypeScript projects typecheck.
    const files = await rendererLane.snapshotFiles(root, 'HEAD');
    for (const file of ['src/main.tsx', 'src/vite-env.d.ts', 'package-lock.json', 'electron/main.ts', 'electron/engineer/run.ts']) assert.ok(files.includes(file), file);
    assert.ok(!files.some((file) => file.startsWith('scripts/') || file.startsWith('tests/')));

    // The image tag follows the trusted metadata files and nothing else.
    for (const file of ['package.json', 'package-lock.json', 'scripts']) await cp(path.join(root, file), path.join(temp, file), { recursive: true });
    const id = await rendererImageId(root);
    assert.match(id, /^ensemble-renderer:[a-f0-9]{64}$/);
    assert.equal(await rendererImageId(temp), id);
    const smoke = path.join(temp, 'scripts/renderer-smoke.cjs');
    await writeFile(smoke, (await readFile(smoke, 'utf8')) + '\n');
    assert.notEqual(await rendererImageId(temp), id);
    console.log('Renderer lane tests passed');
  } finally { await rm(temp, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
