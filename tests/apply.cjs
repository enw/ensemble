const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { rootIdentity, makeReceipt, applyReceipt } = require('../dist-electron/apply.js');

(async () => {
  const outer = await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-apply-test-'));
  const folder = await fs.realpath(outer);
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', folder, ...args], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: outer, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();
  try {
    git('init', '-q');
    await fs.mkdir(path.join(folder, 'src'));
    const file = path.join(folder, 'src/index.js');
    await fs.writeFile(file, 'original\n');
    git('add', 'src/index.js');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base');
    const commit = git('rev-parse', 'HEAD');
    const receipt = async () => makeReceipt(folder, await rootIdentity(folder), commit, 'replacement\n');
    let r = await receipt();
    await fs.chmod(file, 0o640);
    await applyReceipt(r);
    assert.equal(await fs.readFile(file, 'utf8'), 'replacement\n');
    assert.equal((await fs.stat(file)).mode & 0o777, 0o640);
    assert.equal(git('diff', '--cached', '--name-only'), '');
    await assert.rejects(applyReceipt(r));
    await fs.writeFile(file, 'original\n');
    r = await receipt();
    await fs.writeFile(file, 'dirty\n');
    await assert.rejects(applyReceipt(r), /working/);
    await fs.writeFile(file, 'original\n');
    await fs.writeFile(file, 'staged\n'); git('add', 'src/index.js'); await fs.writeFile(file, 'original\n');
    await assert.rejects(applyReceipt(r), /staged/);
    git('reset', '-q', 'HEAD', '--', 'src/index.js');
    await fs.unlink(file); await fs.symlink('/dev/null', file);
    await assert.rejects(applyReceipt(r));
    await fs.unlink(file); await fs.writeFile(file, 'original\n');
    r = await receipt();
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'new head');
    await assert.rejects(applyReceipt(r), /HEAD/);
    console.log('Apply filesystem tests passed');
  } finally { await fs.rm(outer, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
