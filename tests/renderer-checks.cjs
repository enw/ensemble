const assert = require('node:assert/strict');
const { mkdtemp, cp, readFile, writeFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { rendererImageId, checkRenderer } = require('../dist-electron/renderer-checks.js');

(async () => {
  const root = path.resolve(__dirname, '..');
  const temp = await mkdtemp(path.join(os.tmpdir(), 'renderer-metadata-'));
  try {
    for (const file of ['package.json', 'package-lock.json', 'scripts']) await cp(path.join(root, file), path.join(temp, file), { recursive: true });
    const id = await rendererImageId(root);
    assert.match(id, /^ensemble-renderer:[a-f0-9]{64}$/);
    assert.equal(await rendererImageId(temp), id);
    const smoke = path.join(temp, 'scripts/renderer-smoke.cjs');
    await writeFile(smoke, (await readFile(smoke, 'utf8')) + '\n');
    assert.notEqual(await rendererImageId(temp), id);
    await assert.rejects(checkRenderer('relative', id), /candidate path/);
    await assert.rejects(checkRenderer(temp, 'other:latest'), /identifier/);
    console.log('Renderer metadata checks passed');
  } finally { await rm(temp, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
