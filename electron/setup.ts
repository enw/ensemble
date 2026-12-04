import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { git } from './git';

/**
 * Setting up a folder so a project can work in it. Every project's folder is tracked by git and has at least one
 * commit, because the Engineer only ever reads committed files. An empty folder gets a small starter project; a folder
 * with files but no history gets a first commit of what is there. Nothing here runs without the user's consent, which
 * the caller asks for with `describe`.
 */
export type Setup = { kind: 'empty' } | { kind: 'untracked'; files: number };

/** More files than this without any history is left for the user to commit: it is probably missing a .gitignore. */
export const maxUntracked = 500;
const overlooked = new Set(['.git', '.DS_Store']);
// Commits are made as Ensemble, since the scrubbed git environment has no user configuration; hooks never run.
const asEnsemble = ['-c', 'user.name=Ensemble', '-c', 'user.email=ensemble@localhost', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.hooksPath=/dev/null'];

/** How many files a folder holds, counting no further than needed and never following links. */
async function countFiles(folder: string, limit: number): Promise<number> {
  let count = 0;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (overlooked.has(entry.name)) continue;
    count += entry.isDirectory() ? await countFiles(path.join(folder, entry.name), limit - count) : 1;
    if (count > limit) break;
  }
  return count;
}

/** What a folder still needs before a project can work in it, or nothing when it already has a commit. */
export async function setupNeeded(folder: string): Promise<Setup | undefined> {
  if (await git(folder, 'rev-parse', '--verify', '--quiet', 'HEAD').then(() => true, () => false)) return undefined;
  const files = await countFiles(folder, maxUntracked);
  return files === 0 ? { kind: 'empty' } : { kind: 'untracked', files };
}

/** Something to print and a page to serve, so a first request ("make a hello world", "make a website") is one small change that can be run. */
const starterSource = `'use strict';

const http = require('node:http');

// The starting point. Describe a change to the PM and the Engineer will rewrite this file.

/** What \`npm start\` prints. */
function main() {
  return 'Hello';
}

/** The web page \`npm run serve\` shows at http://localhost:3000. */
function page() {
  return '<!doctype html>\\n<title>Hello</title>\\n<h1>Hello</h1>\\n';
}

// Runs only when this file is started directly, so the test can load it without printing or serving anything.
if (require.main === module) {
  if (process.argv[2] === 'serve') {
    http.createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(page());
    }).listen(3000, '127.0.0.1', () => console.log('Serving http://localhost:3000'));
  } else {
    console.log(main());
  }
}

module.exports = { main, page };
`;

/** The starter project for an empty folder: the smallest shape the Engineer can change and check. */
export function starter(folderName: string): Record<string, string> {
  const name = folderName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'project';
  return {
    'package.json': `${JSON.stringify({ name, version: '0.1.0', private: true, scripts: { start: 'node src/index.js', serve: 'node src/index.js serve', build: 'node --check src/index.js', test: 'node test/index.js' } }, null, 2)}\n`,
    'src/index.js': starterSource,
    'test/index.js': "'use strict';\n\n// Checks only that the project loads and that what it still offers returns text, so the first change is free to reshape it.\nconst assert = require('node:assert');\nconst project = require('../src/index.js');\n\nassert.equal(typeof project, 'object');\nfor (const name of ['main', 'page']) if (name in project) assert.equal(typeof project[name](), 'string');\n",
  };
}

/** What setting up will do, in words for the consent dialog. */
export function describe(setup: Setup): string {
  return setup.kind === 'empty'
    ? `This folder is empty. Ensemble will create a small starter project in it (${Object.keys(starter('')).join(', ')}), start tracking it with git, and make the first commit.`
    : `This folder has ${setup.files} ${setup.files === 1 ? 'file' : 'files'} but no git history. Ensemble will start tracking it with git and commit the files as they are now, leaving out anything a .gitignore excludes.`;
}

/** The subject of the commit for an applied change: the brief's title, one line, kept short. */
export const commitSubject = (brief: string) => `engineer: ${(/^Title: *(.+)$/m.exec(brief)?.[1] ?? 'apply a change').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 64)}`;

/** Commit one tracked file, and only that file, as Ensemble. Anything else staged stays staged; hooks never run; nothing is pushed. */
export async function commitFile(folder: string, file: string, subject: string): Promise<void> {
  await git(folder, ...asEnsemble, 'commit', '--quiet', '--no-verify', '--only', '-m', subject, '--', file);
}

/** Make the folder a git repository with a first commit. Files are created only in an empty folder, and never overwritten. */
export async function setUp(folder: string, setup: Setup): Promise<void> {
  if (setup.kind === 'untracked' && setup.files > maxUntracked) throw new Error('Too many files to commit without a history.');
  const files = setup.kind === 'empty' ? Object.entries(starter(path.basename(folder))) : [];
  for (const [file, text] of files) {
    await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await writeFile(path.join(folder, file), text, { flag: 'wx' });
  }
  await git(folder, ...asEnsemble, 'init', '--quiet');
  await git(folder, ...asEnsemble, 'add', ...(files.length ? ['--', ...files.map(([file]) => file)] : ['--all']));
  await git(folder, ...asEnsemble, 'commit', '--quiet', '--no-verify', '-m', setup.kind === 'empty' ? 'chore: start the project' : 'chore: start tracking with git');
}
