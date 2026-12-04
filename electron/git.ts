import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// No user or system configuration, no network, no prompts, no pager.
const env = {
  PATH: '/usr/bin:/bin', HOME: '/nonexistent', LANG: 'C',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: '',
  GIT_NO_LAZY_FETCH: '1', GIT_PAGER: 'cat', PAGER: 'cat',
};

/** Run a git command in a scrubbed environment and return its raw output. Only `setup.ts` runs one that writes (setting up a folder, committing an applied change). */
export async function git(folder: string, ...args: string[]): Promise<Buffer> {
  const result = await exec('/usr/bin/git', ['-C', folder, ...args], {
    env, timeout: 10000, maxBuffer: 512 * 1024, encoding: 'buffer',
  });
  return result.stdout;
}

/** Read one committed regular file. Rejects symlinks, executables, binary and oversized content. */
export async function committedFile(root: string, commit: string, file: string): Promise<Buffer> {
  const entry = (await git(root, 'ls-tree', commit, '--', file)).toString('utf8').trim();
  const match = /^100644 blob ([a-f0-9]{40,64})\t(.+)$/.exec(entry);
  if (!match || match[2] !== file) throw new Error(`Missing or unsafe committed file: ${file}`);
  const bytes = await git(root, 'cat-file', 'blob', match[1]);
  if (bytes.length > 128 * 1024 || bytes.includes(0) || !Buffer.from(bytes.toString('utf8')).equals(bytes)) throw new Error(`Invalid committed file: ${file}`);
  return bytes;
}
