import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type Check = { status: 'passed' | 'failed' | 'not_run'; exitCode: number | null; output: string };
/** A shell script run from a private copy of the input, with optional positional arguments. */
export type Step = { script: string; args?: string[] };
export type Sandbox = {
  hasImage(image: string): Promise<boolean>;
  /** Run one step against a private copy of the input directory, which is itself never written to. */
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
      // Docker itself failing (exit 125, or no daemon to talk to) means nothing was checked, which is not a failed check.
      if (result.code === 125 || /failed to connect to the docker API|Cannot connect to the Docker daemon/i.test(result.output)) throw new Error(`Docker could not run the check. Is Docker running? ${result.output.trim().split('\n')[0].slice(0, 300)}`);
      return { status: result.code === 0 ? 'passed' : 'failed', exitCode: result.code, output: result.output };
    } finally {
      await command(['rm', '-f', name], 10000);
    }
  },
};

const sandboxExec = '/usr/bin/sandbox-exec';
const MAX_OUTPUT = 16384;
const TIMEOUT = 60000;
/**
 * The macOS sandbox profile for a check. Later rules win. The check cannot use the network, can write only inside its
 * own temporary folder, and cannot read the contents of the user's files, other volumes or other programs' temporary
 * files. It can read the system and the Node runtime, and can still see that a path exists.
 */
const profile = `(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath (param "BASE")) (literal "/dev/null"))
(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/private/var/root"))
(allow file-read-data (subpath (param "BASE")) (subpath (param "RUNTIME")))
(deny file-write* (subpath (param "BIN")))`;
/** `npm run`, `npm test` and `npm start` for a project with no dependencies: the script from package.json, run by sh. */
const npmShim = `const args = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const name = args[0] === 'run' || args[0] === 'run-script' ? args[1] : args[0];
const script = ['test', 'start', 'run', 'run-script'].includes(args[0]) && name ? require(process.cwd() + '/package.json').scripts?.[name] : undefined;
if (typeof script !== 'string') { console.error('npm here only runs a script from package.json: ' + args.join(' ')); process.exit(1); }
const done = require('node:child_process').spawnSync('/bin/sh', ['-c', script], { stdio: 'inherit' });
process.exit(done.status ?? 1);
`;
const quoted = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
/** The folder that holds the running Node: the app bundle when this is Electron, otherwise the installation the binary sits in. */
function runtimeRoot(executable: string): string {
  const bundle = executable.match(/^(.*?\.app)\//);
  return bundle ? bundle[1] : path.dirname(path.dirname(executable));
}

/**
 * Checks confined by the macOS sandbox instead of a container, using the Node that is running Ensemble, so nothing has
 * to be installed or started. Weaker than a container: there is no memory limit and no separate user, only the profile
 * above and a time limit.
 */
export const macSandboxWith = (timeout: number): Sandbox => ({
  async hasImage() { return true; },
  async run(input, _image, _tmpfs, step) {
    if (!path.isAbsolute(input) || input.includes('\0')) throw new Error('Invalid candidate path.');
    const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ensemble-check-')));
    const [bin, work, tmp] = ['bin', 'work', 'tmp'].map((name) => path.join(base, name));
    try {
      const node = await realpath(process.execPath);
      await mkdir(bin); await mkdir(tmp);
      await cp(input, work, { recursive: true });
      await writeFile(path.join(bin, 'npm.js'), npmShim);
      await writeFile(path.join(bin, 'node'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quoted(node)} "$@"\n`);
      await writeFile(path.join(bin, 'npm'), `#!/bin/sh\nexec ${quoted(path.join(bin, 'node'))} ${quoted(path.join(bin, 'npm.js'))} "$@"\n`);
      for (const name of ['node', 'npm']) await chmod(path.join(bin, name), 0o755);
      const confined = ['-D', `BASE=${base}`, '-D', `BIN=${bin}`, '-D', `RUNTIME=${runtimeRoot(node)}`, '-p', profile];
      const options = { cwd: work, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: work, TMPDIR: tmp, LANG: 'C' } };
      // If the sandbox itself cannot start, nothing was checked: that is an error, not a failed check.
      if ((await confinedRun([...confined, '/usr/bin/true'], options, 10000)).code !== 0) throw new Error('The macOS sandbox could not start, so the check was not run.');
      const result = await confinedRun([...confined, '/bin/sh', '-c', step.script, 'sh', ...(step.args ?? [])], options, timeout);
      return { status: result.code === 0 ? 'passed' : 'failed', exitCode: result.code, output: result.output };
    } finally {
      await rm(base, { recursive: true, force: true, maxRetries: 3 });
    }
  },
});
export const macSandbox = macSandboxWith(TIMEOUT);

/** Run sandbox-exec in its own process group, so a time limit or the end of the check takes every process it started with it. */
function confinedRun(args: string[], options: { cwd: string; env: Record<string, string> }, timeout: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(sandboxExec, args, { ...options, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const collect = (chunk: Buffer) => { if (output.length < MAX_OUTPUT) output = (output + chunk.toString('utf8')).slice(0, MAX_OUTPUT); };
    const stop = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeout);
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    child.on('error', () => { clearTimeout(timer); resolve({ code: null, output }); });
    child.on('close', (code) => { clearTimeout(timer); stop(); resolve({ code: timedOut ? null : code, output: timedOut ? `${output}\nStopped after ${timeout / 1000} seconds.` : output }); });
  });
}
