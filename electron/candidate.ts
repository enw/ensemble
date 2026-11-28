import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const files = ['package.json', 'src/index.js', 'test/index.js'] as const;
const gitEnvironment = {
  PATH: '/usr/bin:/bin', HOME: os.tmpdir(), LANG: 'C',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: '',
  GIT_NO_LAZY_FETCH: '1', GIT_PAGER: 'cat', PAGER: 'cat',
};

async function git(folder: string, ...args: string[]): Promise<string> {
  const result = await execFileAsync('/usr/bin/git', ['-C', folder, ...args], {
    env: gitEnvironment, timeout: 10000, maxBuffer: 256 * 1024, encoding: 'utf8',
  });
  return result.stdout;
}

/** Create an unconnected, fixed-file snapshot of a committed minimal Node project.
 * This does not authorize source disclosure, execute project code, or modify the original.
 */
export async function snapshotCandidate(folder: string): Promise<{ path: string; outer: string; commit: string }> {
  if (!path.isAbsolute(folder)) throw new Error('Unsupported project: an absolute folder is required.');
  let commit: string;
  let contents: string[];
  try {
    const root = (await git(folder, 'rev-parse', '--show-toplevel')).trim();
    if (await realpath(root) !== await realpath(folder)) throw new Error('Select the repository root.');
    commit = (await git(folder, 'rev-parse', '--verify', 'HEAD^{commit}')).trim();
    if (!/^[a-f0-9]{40,64}$/.test(commit)) throw new Error('Invalid commit.');
    const tree = await git(folder, 'ls-tree', '-r', '--full-tree', commit);
    const entries = tree.trimEnd().split('\n');
    // Reject additional tracked files rather than silently omitting required project inputs.
    if (entries.length !== files.length || files.some((file) => !entries.some((entry) => entry === `100644 blob ${entry.split(' ')[2]?.split('\t')[0]}\t${file}`))) throw new Error('Expected only the fixed regular files.');
    contents = await Promise.all(files.map((file) => git(folder, 'show', `${commit}:${file}`)));
    if (contents.some((content) => content.includes('\0') || Buffer.byteLength(content) > 128 * 1024)) throw new Error('Invalid or oversized file.');
    const pkg = JSON.parse(contents[0]);
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg) ||
        ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies', 'workspaces'].some((key) => key in pkg) ||
        typeof pkg.scripts?.build !== 'string' || typeof pkg.scripts?.test !== 'string') throw new Error('Expected dependency-free build and test scripts.');
  } catch {
    throw new Error('Unsupported project: select a committed dependency-free Node repository containing only package.json, src/index.js and test/index.js, with build and test scripts.');
  }
  const outer = await mkdtemp(path.join(os.tmpdir(), 'ensemble-candidate-'));
  const candidate = path.join(outer, 'input');
  try {
    await mkdir(candidate);
    for (let i = 0; i < files.length; i++) {
      const destination = path.join(candidate, files[i]);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents[i], { flag: 'wx' });
    }
    return { path: candidate, outer, commit };
  } catch (error) {
    await rm(outer, { recursive: true, force: true });
    throw error;
  }
}
