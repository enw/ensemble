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

/** Run a read-only git command in a scrubbed environment and return its raw output. */
export async function git(folder: string, ...args: string[]): Promise<Buffer> {
  const result = await exec('/usr/bin/git', ['-C', folder, ...args], {
    env, timeout: 10000, maxBuffer: 512 * 1024, encoding: 'buffer',
  });
  return result.stdout;
}
