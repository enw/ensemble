import { readFile, rename, stat, writeFile } from 'node:fs/promises';

const MAX_STATE = 2 * 1024 * 1024;
let writing: Promise<void> = Promise.resolve();

/** The saved workspace, or null when there is none or the file is unusable. Callers validate its shape. */
export async function readState(file: string): Promise<unknown> {
  try {
    if ((await stat(file)).size > MAX_STATE) return null;
    return JSON.parse(await readFile(file, 'utf8'));
  } catch { return null; }
}

/** Replace the saved workspace atomically. Only the current user can read the file. */
export function writeState(file: string, value: unknown): Promise<void> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid workspace state.');
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > MAX_STATE) throw new Error('Workspace state is too large to save.');
  const write = writing.then(async () => {
    await writeFile(`${file}.saving`, text, { mode: 0o600 });
    await rename(`${file}.saving`, file);
  });
  writing = write.catch(() => {});
  return write;
}
