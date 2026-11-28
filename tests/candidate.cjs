const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { snapshotCandidate } = require('../dist-electron/candidate.js');

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-snapshot-test-'));
  let candidate;
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', root, ...args], { stdio: 'ignore' });
  try {
    await fs.mkdir(path.join(root, 'src')); await fs.mkdir(path.join(root, 'test'));
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node src/index.js', test: 'node test/index.js' } }));
    await fs.writeFile(path.join(root, 'src/index.js'), 'committed\n');
    await fs.writeFile(path.join(root, 'test/index.js'), 'test\n');
    git('init'); git('add', 'package.json', 'src/index.js', 'test/index.js');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'fixture');
    await fs.writeFile(path.join(root, 'src/index.js'), 'uncommitted\n');
    const result = await snapshotCandidate(root); candidate = result.outer;
    assert.equal((await fs.stat(result.outer)).mode & 0o777, 0o700);
    assert.match(result.commit, /^[a-f0-9]{40,64}$/);
    assert.equal(await fs.readFile(path.join(result.path, 'src/index.js'), 'utf8'), 'committed\n');
    assert.equal(await fs.readFile(path.join(root, 'src/index.js'), 'utf8'), 'uncommitted\n');
    await fs.writeFile(path.join(root, 'extra'), 'extra'); git('add', 'extra');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'extra');
    await assert.rejects(snapshotCandidate(root), /Unsupported project/);
    console.log('Candidate snapshot tests passed');
  } finally {
    if (candidate) await fs.rm(candidate, { recursive: true, force: true });
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
