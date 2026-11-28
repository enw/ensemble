import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Check } from './engineer';

const metadataFiles = ['package.json', 'package-lock.json', 'scripts/Dockerfile.renderer', 'scripts/prepare-renderer.cjs', 'scripts/renderer-smoke.cjs'];
const docker = '/usr/local/bin/docker';
const env = { PATH: '/usr/bin:/bin', HOME: '/nonexistent', LANG: 'C' };

/** Compute the prepared image tag from the trusted app installation, never the candidate. */
export async function rendererImageId(trustedRoot: string): Promise<string> {
  const hash = createHash('sha256');
  for (const file of metadataFiles) {
    const bytes = await readFile(path.join(trustedRoot, file));
    hash.update(`${file}\0${bytes.length}\0`).update(bytes);
  }
  return `ensemble-renderer:${hash.digest('hex')}`;
}

function dockerCommand(args: string[], timeout: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    execFile(docker, ['--host', 'unix:///var/run/docker.sock', '--config', '/nonexistent', ...args], {
      env, timeout, maxBuffer: 64 * 1024, encoding: 'utf8',
    }, (error, stdout, stderr) => resolve({
      code: error ? (typeof error.code === 'number' ? error.code : null) : 0,
      output: (stdout + stderr).slice(0, 16384),
    }));
  });
}

const build = 'node /opt/renderer/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && node /opt/renderer/node_modules/typescript/bin/tsc --noEmit -p tsconfig.electron.json && node /opt/renderer/node_modules/vite/bin/vite.js build --configLoader runner';

async function runCheck(candidate: string, image: string, test: boolean): Promise<Check> {
  const name = `ensemble-renderer-${randomUUID()}`;
  try {
    const command = `mkdir /tmp/work && cp -R /input/. /tmp/work/ && cd /tmp/work && rm -rf node_modules && ln -s /opt/renderer/node_modules node_modules && ${build}${test ? ' && node /opt/renderer/renderer-smoke.cjs' : ''}`;
    const result = await dockerCommand(['run', '--name', name, '--rm', '--pull=never', '--network=none', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--memory=512m', '--memory-swap=512m', '--pids-limit=128', '--cpus=1', '--read-only', '--user', '1000:1000', '--tmpfs', '/tmp:rw,nosuid,size=256m,mode=1777', '--mount', `type=bind,src=${candidate},dst=/input,readonly`, '--workdir', '/tmp', '--entrypoint', 'sh', image, '-c', command], 60000);
    return { status: result.code === 0 ? 'passed' : 'failed', exitCode: result.code, output: result.output };
  } finally {
    await dockerCommand(['rm', '-f', name], 10000);
  }
}

/** For trusted Ensemble self-repo snapshots only. The caller must provide a tag computed from trusted metadata. */
export async function checkRenderer(candidate: string, image: string): Promise<{ build: Check; test: Check }> {
  if (!path.isAbsolute(candidate) || candidate.includes(',') || candidate.includes('\0')) throw new Error('Invalid candidate path.');
  if (!/^ensemble-renderer:[a-f0-9]{64}$/.test(image)) throw new Error('Invalid renderer image identifier.');
  const buildResult = await runCheck(candidate, image, false);
  const test = buildResult.status === 'passed' ? await runCheck(candidate, image, true) : { status: 'not_run' as const, exitCode: null, output: '' };
  return { build: buildResult, test };
}
