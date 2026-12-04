import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { committedFile, git } from '../git';
import { askLocalModel, secret, type LocalModel } from '../local-model';
import { rendererLane } from './lanes/renderer';
import { committedNames, nodeLane } from './lanes/node';
import { dockerSandbox, macSandbox, notRun, type Check, type Sandbox, type Step } from './sandbox';

export type Snapshot = { root: string; commit: string; files: Map<string, Buffer> };
/** What a lane asks the model: `input` is sent as one JSON user message. */
export type LaneRequest = { system: string; schema: object; options: object; input: unknown };
/** An attempt that did not pass: what the model replied, the file it produced, and the check that failed with the end of its output. A reply that could not be used at all failed the `reply` check and produced no file. */
export type Failure = { reply: unknown; replacement?: string; check: 'reply' | 'lint' | 'build' | 'test'; output: string };
class Unusable extends Error { constructor(message: string, readonly reply: unknown) { super(message); } }

/** What differs between supported project shapes. The pipeline and its safety policy live in `run`. */
export type Lane = {
  /** Files the Engineer may replace; each must sit directly inside src. Empty when the folder is not a shape the lane supports. */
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
  /** `texts` are the disclosed files' contents and `files` their names, in the same order. `failure` is the previous attempt, when this one is a retry. */
  request(brief: string, texts: string[], files: string[], failure?: Failure): LaneRequest | Promise<LaneRequest>;
  /** Turn the model reply into the full replacement, or throw. */
  applyEdit(source: string, reply: unknown, target: string): string | Promise<string>;
  /** Whether Apply also commits the file it writes, so the next run builds on it. Not for a checkout the user develops in. */
  commitsApplied: boolean;
  /** Where the checks run: confined by the macOS sandbox, or in a Docker container with the image `verify` names. */
  checks: 'mac-sandbox' | 'container';
  tmpfs: string;
  /** Static checks that run before the build: syntax, and a linter or typechecker where the lane has one. */
  lint?: Step;
  build: Step;
  test: Step;
};

export type Plan = { folder: string; target: string; disclosure: string; lane: Lane };
/** `lint` is there when the lane has static checks. `attempts` counts the model's tries; only the last one that reached the checks is reported. */
export type EngineerResult = { commit: string; replacement: string; diff: string; lint?: Check; build: Check; test: Check; targetPath: string; attempts: number };
export type Dependencies = { sandbox: Sandbox; model: LocalModel };

const MAX_FILE = 128 * 1024;
/** The model's first try, then this many minus one more, each told which check the one before failed and what it printed. */
const MAX_ATTEMPTS = 3;
const MAX_FAILURE_OUTPUT = 2000;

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

/** The lane for a folder: the renderer lane for the running checkout, otherwise a Node lane built from the folder's committed file names. */
async function laneFor(folder: string, trustedRoot: string): Promise<Lane> {
  if (!path.isAbsolute(folder) || !path.isAbsolute(trustedRoot)) throw new Error('An absolute project folder is required.');
  return await realpath(folder) === await realpath(trustedRoot) ? rendererLane : nodeLane(await committedNames(folder));
}

export async function targets(folder: string, trustedRoot: string): Promise<readonly string[]> {
  return (await laneFor(folder, trustedRoot)).targets;
}

/** Decide what a run would touch and disclose, before asking for consent. Reads only the names of the project's committed files. */
export async function plan(folder: string, target: unknown, trustedRoot: string): Promise<Plan> {
  const lane = await laneFor(folder, trustedRoot);
  if (typeof target !== 'string' || !lane.targets.includes(target)) throw new Error('Invalid target.');
  return { folder, target, disclosure: `${lane.disclosure(target)} If a check fails, the end of its output is sent to local Ollama for another attempt, up to ${MAX_ATTEMPTS} in all.`, lane };
}

/** Propose and check one replacement against committed HEAD in a disposable snapshot. Never modifies the project. */
export async function run({ folder, target, lane }: Plan, brief: string, dependencies: Partial<Dependencies> = {}): Promise<EngineerResult> {
  const { sandbox, model }: Dependencies = { sandbox: lane.checks === 'mac-sandbox' ? macSandbox : dockerSandbox, model: askLocalModel, ...dependencies };
  if (typeof brief !== 'string' || !brief.trim() || Buffer.byteLength(brief) > 16000) throw new Error('Invalid brief.');
  if (!lane.targets.includes(target)) throw new Error('Invalid target.');
  if (secret.test(brief)) throw new Error('Apparent secret detected; no model request was made.');
  let committed: Snapshot;
  let image: string;
  try {
    committed = await snapshot(folder, lane);
    image = await lane.verify(committed, sandbox);
  } catch (error) { throw lane.unsupported ? new Error(lane.unsupported) : error; }
  const disclosed = lane.disclosed(target);
  const texts = disclosed.map((file) => committed.files.get(file)!.toString('utf8'));
  const source = committed.files.get(target)!.toString('utf8');
  if (Buffer.byteLength(source) > lane.maxSource) throw new Error('Source is too large; no model request was made.');
  if (texts.some((text) => secret.test(text))) throw new Error('Apparent secret detected; no model request was made.');
  const outer = await mkdtemp(path.join(os.tmpdir(), 'ensemble-candidate-'));
  try {
    const input = path.join(outer, 'input');
    await writeInput(input, committed.files);
    const original = path.join(outer, 'original');
    await writeFile(original, source, { flag: 'wx' });
    /** The last replacement that reached the checks. */
    let checked: string | undefined;
    /** One try: ask the model, write its replacement over the target in the snapshot, and check it. */
    const attempt = async (attempts: number, failure?: Failure): Promise<{ result: EngineerResult; reply: unknown }> => {
      const { input: question, ...request } = await lane.request(brief, texts, disclosed, failure);
      const reply = await model({ ...request, messages: [{ role: 'user', content: JSON.stringify(question) }], maxResponse: 512 * 1024 });
      let replacement: string;
      try {
        replacement = await lane.applyEdit(source, reply, target);
        if (typeof replacement !== 'string' || !replacement.trim() || replacement.includes('\0') || Buffer.byteLength(replacement) > MAX_FILE) throw new Error('Invalid replacement.');
        if (replacement === checked) throw new Error('This is the same change that already failed its checks; make a different one.');
      } catch (error) { throw new Unusable(error instanceof Error ? error.message : 'Invalid replacement.', reply); }
      checked = replacement;
      await writeFile(path.join(input, target), replacement);
      const diff = await unifiedDiff(original, path.join(input, target));
      if (await lane.verify(committed, sandbox) !== image) throw new Error('Trusted inputs changed during the run.');
      const check = (step: Step) => sandbox.run(input, image, lane.tmpfs, step);
      const lint = lane.lint && await check(lane.lint);
      const build = !lint || lint.status === 'passed' ? await check(lane.build) : notRun;
      const test = build.status === 'passed' ? await check(lane.test) : notRun;
      return { reply, result: { commit: committed.commit, replacement, diff, ...(lint ? { lint } : {}), build, test, targetPath: target, attempts } };
    };
    let last: Awaited<ReturnType<typeof attempt>> | undefined;
    let failure: Failure | undefined;
    let unusable: Unusable | undefined;
    let tried = 0;
    for (let attempts = 1; attempts <= MAX_ATTEMPTS; attempts++) {
      tried = attempts;
      try {
        last = await attempt(attempts, failure);
      } catch (error) {
        // A reply that cannot be used is told to the model like a failed check. Anything else ends the run, keeping a result already checked.
        if (error instanceof Unusable) { unusable = error; failure = { reply: error.reply, check: 'reply', output: error.message }; continue; }
        if (last) break;
        throw error;
      }
      const { lint, build, test, replacement } = last.result;
      const failed = ([['lint', lint], ['build', build], ['test', test]] as const).find(([, check]) => check?.status === 'failed');
      // Output that looks like it holds a secret is not sent back; the failed result is reported as it stands.
      if (!failed || secret.test(failed[1]!.output)) break;
      failure = { reply: last.reply, replacement, check: failed[0], output: failed[1]!.output.slice(-MAX_FAILURE_OUTPUT) };
    }
    if (!last) throw new Error(unusable!.message);
    // Every try is counted, including later ones whose replies could not be used.
    return { ...last.result, attempts: tried };
  } finally {
    await rm(outer, { recursive: true, force: true, maxRetries: 3 });
  }
}
