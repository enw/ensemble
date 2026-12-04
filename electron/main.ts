import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { askPM, validateTurns } from './pm';
import { plan, run, targets } from './engineer/run';
import { applyReceipt, makeReceipt, rootIdentity, type Receipt } from './apply';
import { randomUUID } from 'node:crypto';
import { readState, writeState } from './saved-state';
import { outsideControl } from './outside-control';
import { commitFile, commitSubject, describe, maxUntracked, setUp, setupNeeded } from './setup';
import { allowFolder, allowedFolders, codeContext } from './pm-context';

const receipts = new WeakMap<Electron.WebContents, { token: string; receipt: Receipt; busy: boolean; /** Set when Apply also commits the file: the commit's subject. */ subject?: string }>();

const approvedFolders = new WeakMap<Electron.WebContents, Set<string>>();

async function approveFolder(sender: Electron.WebContents, folder: { name: string; path: string }) {
  let folders = approvedFolders.get(sender);
  if (!folders) { folders = new Set(); approvedFolders.set(sender, folders); }
  folders.add(folder.path);
  return { ...folder, targets: await targets(folder.path, app.getAppPath()) };
}

function authorizedWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pathToFileURL(path.join(__dirname, '../dist/index.html')).href) {
    throw new Error('Unauthorized sender.');
  }
  return window;
}

async function directory(candidate: unknown) {
  if (typeof candidate !== 'string' || !candidate || candidate.length > 32768 || !path.isAbsolute(candidate)) throw new Error('Choose a valid folder.');
  try {
    const resolved = await realpath(candidate);
    if (!(await stat(resolved)).isDirectory()) throw new Error();
    return { name: path.basename(resolved) || resolved, path: resolved };
  } catch { throw new Error('Choose an existing folder, not a file.'); }
}

/**
 * A project's folder is always tracked by git with at least one commit. A folder that is not gets set up first, after
 * the user agrees; declining leaves the project without that folder.
 */
async function chosen(window: BrowserWindow, sender: Electron.WebContents, folder: { name: string; path: string }) {
  const setup = await setupNeeded(folder.path);
  if (setup?.kind === 'untracked' && setup.files > maxUntracked) {
    await dialog.showMessageBox(window, {
      type: 'info', title: 'Folder not set up', message: 'This folder needs a first commit.',
      detail: `Folder: ${folder.name}\nPath: ${folder.path}\n\nIt has more than ${maxUntracked} files and no git history, so Ensemble will not commit it for you. Add a .gitignore if it needs one, commit it yourself, then choose it again.`,
      buttons: ['OK'], noLink: true,
    });
    return null;
  }
  if (setup) {
    const result = await dialog.showMessageBox(window, {
      type: 'question', title: 'Set up folder', message: 'Set up this folder?',
      detail: `Folder: ${folder.name}\nPath: ${folder.path}\n\n${describe(setup)}\n\nThe commit is made as “Ensemble” and nothing is pushed anywhere.`,
      buttons: ['Cancel', 'Set up folder'], defaultId: 1, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) return null;
    const current = await directory(folder.path);
    if (current.path !== folder.path) throw new Error('The folder has changed.');
    await setUp(folder.path, setup);
  }
  return approveFolder(sender, folder);
}

ipcMain.handle('folder:choose', async (event) => {
  const window = authorizedWindow(event);
  const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
  return result.canceled || result.filePaths.length !== 1 ? null : chosen(window, event.sender, await directory(result.filePaths[0]));
});
ipcMain.handle('folder:drop', async (event, candidate: unknown) => {
  const window = authorizedWindow(event);
  return chosen(window, event.sender, await directory(candidate));
});

const stateFile = () => path.join(app.getPath('userData'), 'workspace.json');

ipcMain.handle('state:load', async (event) => {
  authorizedWindow(event);
  const saved = await readState(stateFile()) as { projects?: unknown; conversations?: unknown } | null;
  // Saved folders are checked and approved again; one that has gone is dropped from its project.
  // Before version 3 of the file, the projects were "conversations" and each folder was its "project".
  for (const [list, key] of [[saved?.projects, 'folder'], [saved?.conversations, 'project']] as const) {
    for (const project of Array.isArray(list) ? list : []) {
      if (!project || typeof project !== 'object' || !project[key]) continue;
      project[key] = await directory(project[key].path).then((folder) => approveFolder(event.sender, folder)).catch(() => undefined);
    }
  }
  return saved;
});
ipcMain.handle('state:save', async (event, state: unknown) => {
  authorizedWindow(event);
  await writeState(stateFile(), state);
});

let engineerBusy = false;
let applyBusy = false;
ipcMain.handle('engineer:run', async (event, payload: unknown) => {
  const window = authorizedWindow(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid engineer request.');
  if (Object.keys(payload).sort().join(',') !== 'brief,folder,targetPath') throw new Error('Invalid engineer request.');
  const { folder, brief, targetPath } = payload as { folder: unknown; brief: unknown; targetPath: unknown };
  if (typeof folder !== 'string' || !approvedFolders.get(event.sender)?.has(folder) ||
      typeof brief !== 'string' || !brief.trim() || Buffer.byteLength(brief) > 16000) throw new Error('Invalid engineer request.');
  if (engineerBusy || applyBusy) throw new Error('An engineer request or apply is already running.');
  engineerBusy = true;
  try {
    const current = await directory(folder);
    if (current.path !== folder) throw new Error('The folder has changed.');
    const planned = await plan(current.path, targetPath, app.getAppPath()).catch(() => { throw new Error('Invalid engineer request.'); });
    const { target, disclosure } = planned;
    const result = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Confirm Engineer run',
      message: 'Run Engineer on this folder?', detail: `Folder: ${current.name}\nPath: ${current.path}\n\nBrief:\n${brief}\n\nTarget: ${target}\n\n${disclosure}`,
      buttons: ['Cancel', 'Run Engineer'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) return null;
    const confirmed = await directory(folder);
    if (confirmed.path !== folder) throw new Error('The folder has changed.');
    receipts.delete(event.sender);
    const root = await rootIdentity(folder);
    const candidate = await run(planned, brief);
    if ((!candidate.lint || candidate.lint.status === 'passed') && candidate.build?.status === 'passed' && candidate.test?.status === 'passed') {
      const receipt = await makeReceipt(folder, root, candidate.commit, candidate.replacement, target, planned.lane.targets);
      const token = randomUUID();
      receipts.set(event.sender, { token, receipt, busy: false, ...(planned.lane.commitsApplied ? { subject: commitSubject(brief) } : {}) });
      return { ...candidate, applyToken: token };
    }
    return candidate;
  } finally { engineerBusy = false; }
});

ipcMain.handle('engineer:apply', async (event, token: unknown) => {
  const window = authorizedWindow(event);
  const entry = receipts.get(event.sender);
  if (typeof token !== 'string' || !entry || entry.token !== token || entry.busy || engineerBusy || applyBusy) throw new Error('Apply receipt is invalid or already in use. Run Engineer again.');
  entry.busy = true;
  applyBusy = true;
  try {
    const result = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Confirm Apply change', message: 'Apply the reviewed change?',
      detail: `Folder: ${path.basename(entry.receipt.folder)}\nPath: ${entry.receipt.folder}\nFile: ${path.join(entry.receipt.folder, entry.receipt.targetPath)}\n\n${entry.subject ? `Only this file will be replaced, and it will be committed to the project's git history as Ensemble ("${entry.subject}") so the next change builds on it. Nothing else is staged or committed, and nothing is pushed.` : 'Only this file will be replaced. Nothing will be staged or committed.'}`,
      buttons: ['Cancel', 'Apply change'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) return { applied: false };
    if (receipts.get(event.sender) !== entry) throw new Error('Receipt was superseded. Run Engineer again.');
    await applyReceipt(entry.receipt);
    if (receipts.get(event.sender) === entry) receipts.delete(event.sender);
    // The file is written either way; if it cannot be committed the window says so, and the next run will ask for it to be.
    const committed = entry.subject ? await commitFile(entry.receipt.folder, entry.receipt.targetPath, entry.subject).then(() => true, () => false) : undefined;
    return { applied: true, ...(committed === undefined ? {} : { committed }) };
  } finally { entry.busy = false; applyBusy = false; }
});

ipcMain.handle('clipboard:write', (event, text: unknown) => {
  authorizedWindow(event);
  if (typeof text !== 'string' || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > 16000) throw new Error('Invalid clipboard text.');
  clipboard.writeText(text);
});

// Folders the user declined to let the PM read are not asked about again until the next launch.
const unread = new Set<string>();
/** What the PM may be told about the folder's code, once the user has agreed to that for this folder. */
async function contextFor(window: BrowserWindow, folder: string, request: string): Promise<string | undefined> {
  if (unread.has(folder)) return undefined;
  const file = path.join(app.getPath('userData'), 'pm-folders.json');
  if (!(await allowedFolders(file)).includes(folder)) {
    const result = await dialog.showMessageBox(window, {
      type: 'question', title: 'Let the PM read this folder', message: 'Let the PM read this folder?',
      detail: `Folder: ${path.basename(folder)}\nPath: ${folder}\n\nWith each message, Ensemble will send the PM the names of this folder's committed files and the committed lines that match words in your request. They go only to local Ollama on this computer. The folder's own name and path are not sent, and lines that look like secrets are left out.\n\nEnsemble remembers a yes for this folder.`,
      buttons: ['Not now', 'Let the PM read'], defaultId: 1, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) { unread.add(folder); return undefined; }
    await allowFolder(file, folder);
  }
  // A folder that cannot be read just now is no reason to refuse the conversation.
  return codeContext(folder, request).catch(() => undefined);
}

let busy = false;
ipcMain.handle('pm:ask', async (event, payload: unknown) => {
  const window = authorizedWindow(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).sort().join(',') !== 'folder,turns') throw new Error('Invalid conversation history.');
  const { folder } = payload as { folder: unknown };
  if (folder !== null && (typeof folder !== 'string' || !approvedFolders.get(event.sender)?.has(folder))) throw new Error('Invalid conversation history.');
  const turns = validateTurns((payload as { turns: unknown }).turns);
  if (turns[turns.length - 1].role !== 'user') throw new Error('Invalid conversation history.');
  if (busy) throw new Error('A local PM request is already running.');
  busy = true;
  try {
    const said = turns.filter((turn) => turn.role === 'user').slice(-2).map((turn) => turn.content).join('\n');
    return await askPM(turns, undefined, folder === null ? undefined : await contextFor(window, folder, said));
  } finally { busy = false; }
});

// Outside control: another agent on this machine operating the window. Each of its requests is put to the window, which answers.
let mainWindow: BrowserWindow | undefined;
let nextQuestion = 0;
const questions = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: NodeJS.Timeout }>();
const outside = outsideControl(path.join(app.getPath('userData'), 'outside-control.json'), (kind, payload) => new Promise((resolve, reject) => {
  if (!mainWindow || mainWindow.isDestroyed()) return reject(new Error('Ensemble has no open window.'));
  const id = ++nextQuestion;
  const timer = setTimeout(() => { questions.delete(id); reject(new Error('Ensemble did not answer.')); }, 10000);
  questions.set(id, { resolve, reject, timer });
  mainWindow.webContents.send('outside:request', { id, kind, payload });
}));
ipcMain.handle('outside:reply', (event, id: unknown, result: unknown) => {
  authorizedWindow(event);
  const question = typeof id === 'number' ? questions.get(id) : undefined;
  if (!question) return;
  questions.delete(id as number);
  clearTimeout(question.timer);
  // The window answers { error } when it cannot do what was asked.
  const failure = result && typeof result === 'object' && typeof (result as { error?: unknown }).error === 'string' ? (result as { error: string }).error : undefined;
  if (failure) question.reject(new Error(failure.slice(0, 500))); else question.resolve(result);
});
ipcMain.handle('outside:status', (event) => { authorizedWindow(event); return outside.status(); });
ipcMain.handle('outside:set', async (event, enabled: unknown) => {
  const window = authorizedWindow(event);
  if (typeof enabled !== 'boolean') throw new Error('Invalid outside control request.');
  if (enabled) {
    const result = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Turn on outside control', message: 'Let other programs on this Mac operate Ensemble?',
      detail: 'A program you give the connection details to will be able to read your projects, conversations, briefs and folder paths, and run any command in this window, including deleting projects.\n\nIt connects on this computer only and needs a secret token. Engineer runs and Apply still ask you first. You can turn this off at any time, which also retires the token.',
      buttons: ['Cancel', 'Turn on'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) return outside.status();
  }
  await outside.set(enabled);
  return outside.status();
});

const icon = path.join(__dirname, '../assets/icon.png');

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#161c18' : '#fbfbf8',
    title: 'Ensemble',
    icon,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow = window;
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined; });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  void window.loadFile(path.join(__dirname, '../dist/index.html'));
}

app.whenReady().then(() => {
  // An unpackaged app has no bundle icon, so the Dock icon is set at launch.
  app.dock?.setIcon(icon);
  createWindow();
  void outside.resume();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => { void outside.stop(); });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
