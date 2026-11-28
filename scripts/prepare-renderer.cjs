const { createHash } = require('node:crypto');
const { mkdtempSync, copyFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const files = ['package.json', 'package-lock.json', 'scripts/Dockerfile.renderer', 'scripts/prepare-renderer.cjs', 'scripts/renderer-smoke.cjs'];
const hash = createHash('sha256');
for (const file of files) {
  const bytes = readFileSync(path.join(root, file));
  hash.update(`${file}\0${bytes.length}\0`).update(bytes);
}
const image = `ensemble-renderer:${hash.digest('hex')}`;
const context = mkdtempSync(path.join(tmpdir(), 'ensemble-renderer-'));
try {
  for (const [source, destination] of [['package.json', 'package.json'], ['package-lock.json', 'package-lock.json'], ['scripts/Dockerfile.renderer', 'Dockerfile'], ['scripts/renderer-smoke.cjs', 'renderer-smoke.cjs']]) {
    copyFileSync(path.join(root, source), path.join(context, destination));
  }
  const result = spawnSync('/usr/local/bin/docker', ['--host', 'unix:///var/run/docker.sock', '--config', '/nonexistent', 'build', '--pull=false', '--tag', image, context], {
    env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', LANG: 'C' }, stdio: 'inherit', timeout: 600000,
  });
  if (result.error || result.status !== 0) throw result.error || new Error(`Docker build failed (${result.status}).`);
  console.log(`Prepared ${image}`);
} finally {
  rmSync(context, { recursive: true, force: true });
}
