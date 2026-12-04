// Setting up a folder: an empty one gets a starter project, one with files but no history gets a first commit.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, maxUntracked, setUp, setupNeeded } = require('../dist-electron/setup.js');
const { targets } = require('../dist-electron/engineer/run.js');

(async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-setup-')));
  const git = (folder, ...args) => execFileSync('/usr/bin/git', ['-C', folder, ...args], { encoding: 'utf8' }).trim();
  const make = (name) => { const folder = path.join(root, name); fs.mkdirSync(folder); return folder; };
  try {
    // An empty folder becomes the shape the Engineer can change, committed, with nothing else tracked.
    const empty = make('My App!');
    fs.writeFileSync(path.join(empty, '.DS_Store'), 'x');
    const needed = await setupNeeded(empty);
    assert.deepEqual(needed, { kind: 'empty' });
    assert.match(describe(needed), /starter project.*package\.json, src\/index\.js, test\/index\.js.*first commit/);
    await setUp(empty, needed);
    assert.equal(await setupNeeded(empty), undefined);
    assert.deepEqual(git(empty, 'ls-files').split('\n'), ['package.json', 'src/index.js', 'test/index.js']);
    assert.equal(git(empty, 'log', '--format=%an|%s'), 'Ensemble|chore: start the project');
    assert.equal(JSON.parse(fs.readFileSync(path.join(empty, 'package.json'), 'utf8')).name, 'my-app');
    assert.deepEqual(await targets(empty, path.join(__dirname, '..')), ['src/index.js']);
    // The starter's own checks pass as written.
    for (const script of ['build', 'test']) execFileSync('npm', ['run', '--silent', script], { cwd: empty, stdio: 'ignore' });
    // It can be run from the start: something to print, and a page it would serve.
    assert.equal(execFileSync('npm', ['start', '--silent'], { cwd: empty, encoding: 'utf8' }), 'Hello\n');
    assert.match(require(path.join(empty, 'src/index.js')).page(), /<h1>Hello<\/h1>/);

    // Files without a history are committed as they are, leaving out what a .gitignore excludes; none are changed.
    const untracked = make('existing');
    fs.writeFileSync(path.join(untracked, 'notes.txt'), 'mine');
    fs.writeFileSync(path.join(untracked, 'secret.log'), 'ignored');
    fs.writeFileSync(path.join(untracked, '.gitignore'), '*.log\n');
    const first = await setupNeeded(untracked);
    assert.deepEqual(first, { kind: 'untracked', files: 3 });
    assert.match(describe(first), /3 files but no git history/);
    await setUp(untracked, first);
    assert.deepEqual(git(untracked, 'ls-files').split('\n'), ['.gitignore', 'notes.txt']);
    assert.equal(fs.readFileSync(path.join(untracked, 'notes.txt'), 'utf8'), 'mine');
    assert.equal(await setupNeeded(untracked), undefined);

    // A repository with no commit yet is treated the same way, and its hooks do not run.
    const unborn = make('unborn');
    git(unborn, 'init', '--quiet');
    fs.writeFileSync(path.join(unborn, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(path.join(unborn, 'a.txt'), 'a');
    await setUp(unborn, await setupNeeded(unborn));
    assert.equal(git(unborn, 'log', '--format=%s'), 'chore: start tracking with git');

    // Too many files with no history is left to the user, and an existing file is never overwritten.
    const big = make('big');
    for (let i = 0; i <= maxUntracked; i++) fs.writeFileSync(path.join(big, `f${i}`), '');
    const tooMany = await setupNeeded(big);
    assert.equal(tooMany.files > maxUntracked, true);
    await assert.rejects(setUp(big, tooMany), /Too many files/);
    assert.equal(fs.existsSync(path.join(big, '.git')), false);
    const raced = make('raced');
    fs.writeFileSync(path.join(raced, 'package.json'), 'mine');
    await assert.rejects(setUp(raced, { kind: 'empty' }));
    assert.equal(fs.readFileSync(path.join(raced, 'package.json'), 'utf8'), 'mine');
    console.log('Folder setup tests passed');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
