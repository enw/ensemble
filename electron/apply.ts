import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const env = { PATH: '/usr/bin:/bin', HOME: os.tmpdir(), LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_PAGER: 'cat', PAGER: 'cat' };
async function git(folder: string, ...args: string[]) {
  return (await exec('/usr/bin/git', ['-C', folder, ...args], { env, timeout: 10000, maxBuffer: 256 * 1024, encoding: 'buffer' })).stdout;
}
type Identity = { dev: number; ino: number };
function same(a: Identity, b: Identity) { return a.dev === b.dev && a.ino === b.ino; }
const allowedTargets = new Set(['src/index.js', 'src/main.tsx', 'src/Canvas.tsx', 'src/ProposalPicker.tsx', 'src/Workspace.tsx', 'src/style.css']);
export type Receipt = { folder: string; root: Identity; gitDir: string; gitIdentity: Identity; src: Identity; target: Identity; targetPath: string; commit: string; baseline: Buffer; replacement: Buffer };

export async function rootIdentity(folder: string): Promise<Identity> {
  if (await realpath(folder) !== folder) throw new Error('Project folder has changed.');
  const root = await lstat(folder);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Project folder has changed.');
  return root;
}

/** The baseline is always read from Git, never from the renderer. */
export async function makeReceipt(folder: string, root: Identity, commit: string, replacement: string, targetPath = 'src/index.js'): Promise<Receipt> {
  if (!allowedTargets.has(targetPath)) throw new Error('Unsupported source path.');
  if (!/^[a-f0-9]{40,64}$/.test(commit) || !same(root, await rootIdentity(folder))) throw new Error('Project changed during the run; run Engineer again.');
  const baseline = await git(folder, 'show', `${commit}:${targetPath}`);
  if (baseline.length > 128 * 1024 || Buffer.byteLength(replacement) > 128 * 1024) throw new Error('Invalid candidate.');
  const gitDir = await realpath((await git(folder, 'rev-parse', '--absolute-git-dir')).toString().trim());
  const gitIdentity = await lstat(gitDir);
  const src = await lstat(path.join(folder, 'src'));
  const target = await lstat(path.join(folder, targetPath));
  if (!gitIdentity.isDirectory() || !src.isDirectory() || src.isSymbolicLink() || !target.isFile() || target.isSymbolicLink() || target.nlink !== 1) throw new Error('Unsafe project source path.');
  return { folder, root, gitDir, gitIdentity, src, target, targetPath, commit, baseline, replacement: Buffer.from(replacement) };
}

async function validate(receipt: Receipt) {
  const { folder, root, commit, baseline, targetPath } = receipt;
  if (!allowedTargets.has(targetPath)) throw new Error('Unsupported source path.');
  if (!same(root, await rootIdentity(folder))) throw new Error('Project folder was replaced.');
  const gitDir = await realpath((await git(folder, 'rev-parse', '--absolute-git-dir')).toString().trim());
  if (gitDir !== receipt.gitDir || !same(receipt.gitIdentity, await lstat(gitDir))) throw new Error('Repository was replaced.');
  const top = (await git(folder, 'rev-parse', '--show-toplevel')).toString().trim();
  if (await realpath(top) !== folder || (await git(folder, 'rev-parse', '--verify', 'HEAD^{commit}')).toString().trim() !== commit) throw new Error('Repository or HEAD changed.');
  const stage = (await git(folder, 'ls-files', '--stage', '--', targetPath)).toString();
  if (!new RegExp(`^100644 [a-f0-9]{40,64} 0\\t${targetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n$`).test(stage) || !(await git(folder, 'show', `:${targetPath}`)).equals(baseline)) throw new Error(`The staged ${targetPath} changed.`);
  const dir = await lstat(path.join(folder, 'src'));
  const target = await lstat(path.join(folder, targetPath));
  if (!dir.isDirectory() || dir.isSymbolicLink() || !target.isFile() || target.isSymbolicLink() || target.nlink !== 1 || !same(dir, receipt.src) || !same(target, receipt.target)) throw new Error('Unsafe or replaced src directory or target.');
  if (!(await readFile(path.join(folder, targetPath))).equals(baseline)) throw new Error(`The working ${targetPath} changed.`);
  return { dir, target };
}

/** Best-effort checks cannot eliminate races with external processes between validation and rename. */
export async function applyReceipt(receipt: Receipt): Promise<void> {
  let temporary: string | undefined;
  try {
    const before = await validate(receipt);
    temporary = path.join(receipt.folder, 'src', `.ensemble-${randomUUID()}.tmp`);
    const file = await open(temporary, 'wx', before.target.mode & 0o777);
    try { await file.chmod(before.target.mode & 0o777); await file.writeFile(receipt.replacement); } finally { await file.close(); }
    const after = await validate(receipt);
    if (!same(before.dir, after.dir) || !same(before.target, after.target) || before.target.mode !== after.target.mode) throw new Error('The source path was replaced.');
    await rename(temporary, path.join(receipt.folder, receipt.targetPath));
    temporary = undefined;
  } catch (error) {
    throw new Error(`Cannot apply: ${error instanceof Error ? error.message : 'project changed'}. Review the project and run Engineer again.`);
  } finally {
    if (temporary) await rm(temporary, { force: true }).catch(() => {});
  }
}
