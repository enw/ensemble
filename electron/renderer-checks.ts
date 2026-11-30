import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { dockerSandbox, notRun, type Check } from './engineer/sandbox';

const metadataFiles = ['package.json', 'package-lock.json', 'scripts/Dockerfile.renderer', 'scripts/prepare-renderer.cjs', 'scripts/renderer-smoke.cjs'];

/** Compute the prepared image tag from the trusted app installation, never the candidate. */
export async function rendererImageId(trustedRoot: string): Promise<string> {
  const hash = createHash('sha256');
  for (const file of metadataFiles) {
    const bytes = await readFile(path.join(trustedRoot, file));
    hash.update(`${file}\0${bytes.length}\0`).update(bytes);
  }
  return `ensemble-renderer:${hash.digest('hex')}`;
}

const build = 'node /opt/renderer/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && node /opt/renderer/node_modules/typescript/bin/tsc --noEmit -p tsconfig.electron.json && node /opt/renderer/node_modules/vite/bin/vite.js build --configLoader runner';

function runCheck(candidate: string, image: string, test: boolean): Promise<Check> {
  return dockerSandbox.run(candidate, image, 'rw,nosuid,size=256m,mode=1777', { script: `rm -rf node_modules && ln -s /opt/renderer/node_modules node_modules && ${build}${test ? ' && node /opt/renderer/renderer-smoke.cjs' : ''}` });
}

/** For trusted Ensemble self-repo snapshots only. The caller must provide a tag computed from trusted metadata. */
export async function checkRenderer(candidate: string, image: string): Promise<{ build: Check; test: Check }> {
  if (!path.isAbsolute(candidate) || candidate.includes(',') || candidate.includes('\0')) throw new Error('Invalid candidate path.');
  if (!/^ensemble-renderer:[a-f0-9]{64}$/.test(image)) throw new Error('Invalid renderer image identifier.');
  const buildResult = await runCheck(candidate, image, false);
  const test = buildResult.status === 'passed' ? await runCheck(candidate, image, true) : notRun;
  return { build: buildResult, test };
}
