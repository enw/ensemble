import { committedFile, git } from './git';
import { secret } from './local-model';
import { describeSymbol, outline, outlined } from './outline';
import { readState, writeState } from './saved-state';

/**
 * What the PM is told about a project's code: the names of its committed files, the committed lines that match words
 * in the request, and an outline of the files those point to. It is gathered here, by listing and searching the last commit, and not by the model, because
 * the local model is small: it is handed a few relevant facts instead of being asked to go and look. Nothing is read
 * from the working tree, and the folder's own name and path are never part of it.
 */
const MAX_FILES = 120;
const MAX_TERMS = 6;
const PER_FILE = 3;
const MAX_HITS = 24;
const MAX_LINE = 160;
const MAX_OUTLINED = 6;
const MAX_SYMBOLS = 15;
const MAX_ALLOWED = 500;
// Generated and vendored files say little about a project and would crowd out what does.
const skipped = [':(exclude)*.lock', ':(exclude)package-lock.json', ':(exclude)*.min.*', ':(exclude)*.map', ':(exclude)node_modules', ':(exclude)dist', ':(exclude)vendor'];
const generated = /(^|\/)(node_modules|dist|vendor)\/|\.lock$|(^|\/)package-lock\.json$|\.min\.|\.map$|\.(png|jpe?g|gif|ico|woff2?)$/;
const common = new Set(('about above after again all also and any are because been before being between both but can cannot could does doing done each else ' +
  'for from had has have having here how into its just like make makes more most much must need needs new not now only other our out over please same she should ' +
  'show some such than that the their them then there these they thing things this those through too under until use used using see very want wants was way were what ' +
  'when where which while who why will with without would you your add adds change changes fix fixes update remove work works').split(' '));

/** The words in a request worth searching for: names that look like code, words that appear in a file's name, then longer words. */
export function searchTerms(request: string, files: string[]): string[] {
  const names = files.join('\n').toLowerCase();
  const scores = new Map<string, number>();
  for (const word of request.match(/[A-Za-z_][A-Za-z0-9_]{2,}/g) ?? []) {
    const term = word.toLowerCase();
    if (common.has(term) || term.length > 40) continue;
    const score = (names.includes(term) ? 2 : 0) + (/[a-z][A-Z]|_|\d/.test(word) ? 1 : 0) + term.length / 40;
    scores.set(term, Math.max(scores.get(term) ?? 0, score));
  }
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, MAX_TERMS).map(([term]) => term);
}

/** Committed lines containing a term, as `path:line: text`. A line that looks like a secret is left out. */
async function matches(folder: string, commit: string, term: string): Promise<string[]> {
  // git grep exits with 1 when nothing matches; that and any other failure simply mean no lines for this term.
  const found = await git(folder, 'grep', '-n', '-I', '-i', '-F', `--max-count=${PER_FILE}`, '-e', term, commit, '--', '.', ...skipped).then((out) => out.toString('utf8'), () => '');
  return found.split('\n').flatMap((line) => {
    const match = /^[a-f0-9]+:([^:]+):(\d+):(.*)$/.exec(line);
    const text = match?.[3].trim() ?? '';
    return match && text && !secret.test(text) ? [`${match[1]}:${match[2]}: ${text.slice(0, MAX_LINE)}`] : [];
  });
}

/** The facts for one request, or nothing when the folder has no commit or no files to speak of. */
export async function codeContext(folder: string, request: string): Promise<string | undefined> {
  const commit = (await git(folder, 'rev-parse', '--verify', 'HEAD')).toString('utf8').trim();
  const files = (await git(folder, 'ls-tree', '-r', '--name-only', commit)).toString('utf8').split('\n').filter((file) => file && !generated.test(file));
  if (!files.length) return undefined;
  const terms = searchTerms(request, files);
  // Files named after something in the request come first, then the shallowest, so a long list is cut where it matters least.
  const named = (file: string) => terms.some((term) => file.toLowerCase().includes(term));
  const depth = (file: string) => file.split('/').length;
  const listed = [...files].sort((a, b) => Number(named(b)) - Number(named(a)) || depth(a) - depth(b) || a.localeCompare(b)).slice(0, MAX_FILES);
  const hits: string[] = [];
  for (const term of terms) {
    // Only lines from files that are listed: the search itself cannot leave out every kind of file the list does.
    for (const hit of await matches(folder, commit, term)) if (hits.length < MAX_HITS && !hits.includes(hit) && files.includes(hit.slice(0, hit.indexOf(':')))) hits.push(hit);
  }
  // What the most relevant files define: those named after the request, then those with matching lines.
  const relevant = [...new Set([...listed.filter(named), ...hits.map((hit) => hit.slice(0, hit.indexOf(':')))])].filter(outlined).slice(0, MAX_OUTLINED);
  const outlines: string[] = [];
  for (const file of relevant) {
    const symbols = await committedFile(folder, commit, file).then((bytes) => outline(file, bytes.toString('utf8')), () => undefined);
    const line = symbols?.length ? `${file}: ${symbols.slice(0, MAX_SYMBOLS).map(describeSymbol).join('; ')}${symbols.length > MAX_SYMBOLS ? `; and ${symbols.length - MAX_SYMBOLS} more` : ''}` : '';
    if (line && !secret.test(line)) outlines.push(line);
  }
  return [
    `Committed files (${files.length}):`, ...listed, ...(files.length > listed.length ? [`(and ${files.length - listed.length} more)`] : []),
    '', ...(hits.length ? [`Lines matching words from the request (${terms.join(', ')}):`, ...hits] : ['No committed line matches the words in the request.']),
    ...(outlines.length ? ['', 'What those files define, with line numbers:', ...outlines] : []),
  ].join('\n');
}

/** The folders the user has let the PM read, kept in a file only the main process writes. */
export async function allowedFolders(file: string): Promise<string[]> {
  const saved = await readState(file) as { allowed?: unknown } | null;
  return Array.isArray(saved?.allowed) ? saved.allowed.filter((item): item is string => typeof item === 'string').slice(-MAX_ALLOWED) : [];
}

export async function allowFolder(file: string, folder: string): Promise<void> {
  const allowed = await allowedFolders(file);
  if (!allowed.includes(folder)) await writeState(file, { allowed: [...allowed, folder].slice(-MAX_ALLOWED) });
}
