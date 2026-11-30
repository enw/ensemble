import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { committedFile, git } from '../git';
import { rendererLane } from './lanes/renderer';
import { threeFileLane } from './lanes/three-file';
import { dockerSandbox, notRun, type Check, type Sandbox, type Step } from './sandbox';

export type Snapshot = { root: string; commit: string; files: Map<string, Buffer> };
export type ModelRequest = { system: string; schema: object; options: object; input: unknown };

/** What differs between supported project shapes. The pipeline and its safety policy live in `run`. */
export type Lane = {
  /** Files the Engineer may replace; each must sit directly inside src. */
  targets: readonly string[];
  /** Shown in the consent dialog before anything is read or sent. */
  disclosure(target: string): string;
  /** When set, replaces any snapshot or verification error. */
  unsupported?: string;
  /** Committed files copied into the disposable snapshot. */
  snapshotFiles(root: string, commit: string): Promise<string[]>;
  /** Extra preconditions. Returns the check image; called again just before the checks run. */
  verify(snapshot: Snapshot, sandbox: Sandbox): Promise<string>;
  /** Largest target source, in bytes, that fits the model request. */
  maxSource: number;
  /** Snapshot files whose text is sent to the model, target first. */
  disclosed(target: string): string[];
  request(brief: string, texts: string[]): ModelRequest;
  /** Turn the model reply into the full replacement, or throw. */
  applyEdit(source: string, reply: unknown): string;
  tmpfs: string;
  build: Step;
  test: Step;
};

export type Plan = { folder: string; target: string; disclosure: string; lane: Lane };
export type EngineerResult = { commit: string; replacement: string; diff: string; build: Check; test: Check; targetPath: string };
export type Dependencies = { sandbox: Sandbox; askModel: (request: ModelRequest) => Promise<unknown> };

const MAX_FILE = 128 * 1024;
const secret = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/i;

function askLocalModel(request: ModelRequest): Promise<unknown> {
  const body = JSON.stringify({
    model: 'qwen3.5:4b', stream: false, think: false, format: request.schema, options: request.options,
    messages: [{ role: 'system', content: request.system }, { role: 'user', content: JSON.stringify(request.input) }],
  });
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: 11434, path: '/api/chat', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, agent: false }, (response) => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error(`Local model returned HTTP ${response.statusCode}.`)); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 512 * 1024) { req.destroy(new Error('Model response too large.')); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('Local model response interrupted.')));
      response.on('end', () => {
        try { resolve(JSON.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')).message.content)); }
        catch { reject(new Error('Invalid model response.')); }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('Local model timed out.')), 120000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end(body);
  });
}

function unifiedDiff(original: string, edited: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/diff', ['-u', '-L', 'original', '-L', 'edited', original, edited], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C' }, timeout: 10000, maxBuffer: 512 * 1024, encoding: 'utf8',
    }, (error, stdout) => {
      if (error && error.code === 1) resolve(stdout);
      else reject(new Error('Could not generate candidate diff.'));
    });
  });
}

async function snapshot(folder: string, lane: Lane): Promise<Snapshot> {
  const root = await realpath(folder);
  if (await realpath((await git(root, 'rev-parse', '--show-toplevel')).toString().trim()) !== root) throw new Error('Select the repository root.');
  const commit = (await git(root, 'rev-parse', '--verify', 'HEAD^{commit}')).toString().trim();
  if (!/^[a-f0-9]{40,64}$/.test(commit)) throw new Error('Invalid commit.');
  const files = new Map<string, Buffer>();
  for (const file of await lane.snapshotFiles(root, commit)) files.set(file, await committedFile(root, commit, file));
  return { root, commit, files };
}

/** Write the snapshot where an unprivileged container can read it and nothing else can write it. */
async function writeInput(input: string, files: Map<string, Buffer>): Promise<void> {
  const directories = new Set([input]);
  await mkdir(input);
  for (const [file, bytes] of files) {
    const destination = path.join(input, file);
    await mkdir(path.dirname(destination), { recursive: true });
    for (let dir = path.dirname(destination); dir !== input; dir = path.dirname(dir)) directories.add(dir);
    await writeFile(destination, bytes, { flag: 'wx' });
    await chmod(destination, 0o644);
  }
  for (const dir of directories) await chmod(dir, 0o755);
}

/** Editable targets for a folder: the renderer lane for the running checkout, otherwise the three-file lane. */
async function laneFor(folder: string, trustedRoot: string): Promise<Lane> {
  if (!path.isAbsolute(folder) || !path.isAbsolute(trustedRoot)) throw new Error('An absolute project folder is required.');
  return await realpath(folder) === await realpath(trustedRoot) ? rendererLane : threeFileLane;
}

export async function targets(folder: string, trustedRoot: string): Promise<readonly string[]> {
  return (await laneFor(folder, trustedRoot)).targets;
}

/** Decide what a run would touch and disclose, before asking for consent. Reads nothing from the project. */
export async function plan(folder: string, target: unknown, trustedRoot: string): Promise<Plan> {
  const lane = await laneFor(folder, trustedRoot);
  if (typeof target !== 'string' || !lane.targets.includes(target)) throw new Error('Invalid target.');
  return { folder, target, disclosure: lane.disclosure(target), lane };
}

/** Propose and check one replacement against committed HEAD in a disposable snapshot. Never modifies the project. */
export async function run({ folder, target, lane }: Plan, brief: string, dependencies: Partial<Dependencies> = {}): Promise<EngineerResult> {
  const { sandbox, askModel }: Dependencies = { sandbox: dockerSandbox, askModel: askLocalModel, ...dependencies };
  if (typeof brief !== 'string' || !brief.trim() || Buffer.byteLength(brief) > 16000) throw new Error('Invalid brief.');
  if (!lane.targets.includes(target)) throw new Error('Invalid target.');
  if (secret.test(brief)) throw new Error('Apparent secret detected; no model request was made.');
  let committed: Snapshot;
  let image: string;
  try {
    committed = await snapshot(folder, lane);
    image = await lane.verify(committed, sandbox);
  } catch (error) { throw lane.unsupported ? new Error(lane.unsupported) : error; }
  const texts = lane.disclosed(target).map((file) => committed.files.get(file)!.toString('utf8'));
  const source = committed.files.get(target)!.toString('utf8');
  if (Buffer.byteLength(source) > lane.maxSource) throw new Error('Source is too large; no model request was made.');
  if (texts.some((text) => secret.test(text))) throw new Error('Apparent secret detected; no model request was made.');
  const outer = await mkdtemp(path.join(os.tmpdir(), 'ensemble-candidate-'));
  try {
    const input = path.join(outer, 'input');
    await writeInput(input, committed.files);
    const replacement = lane.applyEdit(source, await askModel(lane.request(brief, texts)));
    if (!replacement.trim() || replacement.includes('\0') || Buffer.byteLength(replacement) > MAX_FILE) throw new Error('Invalid replacement.');
    const original = path.join(outer, 'original');
    await writeFile(original, source, { flag: 'wx' });
    await writeFile(path.join(input, target), replacement);
    const diff = await unifiedDiff(original, path.join(input, target));
    if (await lane.verify(committed, sandbox) !== image) throw new Error('Trusted inputs changed during the run.');
    const build = await sandbox.run(input, image, lane.tmpfs, lane.build);
    const test = build.status === 'passed' ? await sandbox.run(input, image, lane.tmpfs, lane.test) : notRun;
    return { commit: committed.commit, replacement, diff, build, test, targetPath: target };
  } finally {
    await rm(outer, { recursive: true, force: true, maxRetries: 3 });
  }
}
