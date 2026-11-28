const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let mountedOuter;
// Load the snapshot module before stubbing Docker so its promisified Git stays intact.
require('../dist-electron/candidate.js');
if (process.env.MOCK_DOCKER === '1') {
  const child = require('node:child_process');
  const original = child.execFile;
  child.execFile = (command, args, options, callback) => {
    if (command !== '/usr/local/bin/docker') return original(command, args, options, callback);
    if (args.includes('run')) {
      const mount = args[args.indexOf('--mount') + 1];
      const input = mount.match(/^type=bind,src=(.*),dst=\/input,readonly$/)[1];
      const stat = require('node:fs').statSync;
      assert.equal(stat(input).mode & 0o777, 0o755);
      mountedOuter = path.dirname(input);
      assert.equal(stat(mountedOuter).mode & 0o777, 0o700);
    }
    process.nextTick(() => callback(null, '', ''));
  };
}
const { engineer } = require('../dist-electron/engineer.js');

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ensemble-engineer-test-'));
  const originalRequest = http.request;
  let replacement = "module.exports = 'new';\n";
  let requests = 0;
  http.request = (options, callback) => {
    requests++;
    assert.equal(options.hostname, '127.0.0.1');
    const request = new EventEmitter();
    request.end = (body) => {
      const messages = JSON.parse(body).messages;
      const input = JSON.parse(messages[1].content);
      assert.match(input.source, /old/);
      assert.doesNotMatch(input.source, /uncommitted/);
      const response = new EventEmitter(); response.statusCode = 200;
      process.nextTick(() => {
        callback(response);
        response.emit('data', Buffer.from(JSON.stringify({ message: { content: JSON.stringify({ replacement }) } })));
        response.emit('end'); request.emit('close');
      });
    };
    request.destroy = (error) => request.emit('error', error);
    return request;
  };
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', root, ...args], { stdio: 'ignore' });
  try {
    await fs.mkdir(path.join(root, 'src')); await fs.mkdir(path.join(root, 'test'));
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node -e "require(\'fs\').writeFileSync(\'build-marker\', \'x\'); try { require(\'fs\').writeFileSync(\'/input/package.json\', \'x\'); process.exit(1) } catch {}"', test: 'node test/index.js' } }));
    await fs.writeFile(path.join(root, 'src/index.js'), "module.exports = 'old';\n");
    await fs.writeFile(path.join(root, 'test/index.js'), "if (require('fs').existsSync('build-marker') || require('../src/index.js') !== 'new' || process.getuid() === 0) process.exit(1);\n");
    git('init'); git('add', 'package.json', 'src/index.js', 'test/index.js');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'fixture');
    await fs.writeFile(path.join(root, 'src/index.js'), 'uncommitted\n');
    await assert.rejects(engineer(root, 'password = "abcdefghijk"'), /Apparent secret/);
    assert.equal(requests, 0);
    replacement = "module.exports = 'old';\n";
    await assert.rejects(engineer(root, 'Change old to new.'), /no change/i);
    replacement = "module.exports = 'new';\n";
    const result = await engineer(root, 'Change old to new.');
    if (mountedOuter) await assert.rejects(fs.stat(mountedOuter), { code: 'ENOENT' });
    assert.equal(result.replacement, replacement);
    assert.match(result.diff, /--- original\n\+\+\+ edited\n/);
    assert.match(result.diff, /-module\.exports = 'old';\n\+module\.exports = 'new';/);
    assert.equal(result.build.status, 'passed', result.build.output);
    assert.equal(result.test.status, 'passed', result.test.output);
    assert.equal(await fs.readFile(path.join(root, 'src/index.js'), 'utf8'), 'uncommitted\n');
    console.log(process.env.MOCK_DOCKER === '1' ? 'Engineer fixture with mocked Docker passed' : 'Engineer fixture and Docker checks passed');
  } finally {
    http.request = originalRequest;
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
