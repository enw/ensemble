import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export type Check = { status: 'passed' | 'failed' | 'not_run'; exitCode: number | null; output: string };
/** A shell script run from a private copy of the input, with optional positional arguments. */
export type Step = { script: string; args?: string[] };
export type Sandbox = {
  hasImage(image: string): Promise<boolean>;
  /** Run one step against a read-only input directory in a disposable container. */
  run(input: string, image: string, tmpfs: string, step: Step): Promise<Check>;
};

export const notRun: Check = { status: 'not_run', exitCode: null, output: '' };

const docker = '/usr/local/bin/docker';
const env = { PATH: '/usr/bin:/bin', HOME: '/nonexistent', LANG: 'C' };

function command(args: string[], timeout: number, maxBuffer = 64 * 1024): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    execFile(docker, ['--host', 'unix:///var/run/docker.sock', '--config', '/nonexistent', ...args], {
      env, timeout, maxBuffer, encoding: 'utf8',
    }, (error, stdout, stderr) => resolve({
      code: error ? (typeof error.code === 'number' ? error.code : null) : 0,
      output: (stdout + stderr).slice(0, 16384),
    }));
  });
}

/** Offline, non-root, resource-bounded containers that never pull an image. */
export const dockerSandbox: Sandbox = {
  async hasImage(image) {
    return (await command(['image', 'inspect', image], 10000, 1024 * 1024)).code === 0;
  },
  async run(input, image, tmpfs, step) {
    if (!path.isAbsolute(input) || input.includes(',') || input.includes('\0')) throw new Error('Invalid candidate path.');
    const name = `ensemble-${randomUUID()}`;
    try {
      const result = await command([
        'run', '--name', name, '--rm', '--pull=never', '--network=none', '--cap-drop=ALL',
        '--security-opt=no-new-privileges', '--memory=512m', '--memory-swap=512m', '--pids-limit=128',
        '--cpus=1', '--read-only', '--user', '1000:1000', '--tmpfs', `/tmp:${tmpfs}`,
        '--mount', `type=bind,src=${input},dst=/input,readonly`, '--workdir', '/tmp', '--entrypoint', 'sh',
        image, '-c', `mkdir /tmp/work && cp -R /input/. /tmp/work/ && cd /tmp/work && ${step.script}`, 'sh', ...(step.args ?? []),
      ], 60000);
      return { status: result.code === 0 ? 'passed' : 'failed', exitCode: result.code, output: result.output };
    } finally {
      await command(['rm', '-f', name], 10000);
    }
  },
};
