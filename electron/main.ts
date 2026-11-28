import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { askPM, validateTurns } from './pm';
import { engineer } from './engineer';

const approvedFolders = new WeakMap<Electron.WebContents, Set<string>>();

function approveFolder(sender: Electron.WebContents, folder: { name: string; path: string }) {
  let folders = approvedFolders.get(sender);
  if (!folders) { folders = new Set(); approvedFolders.set(sender, folders); }
  folders.add(folder.path);
  return folder;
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

ipcMain.handle('project:choose', async (event) => {
  const window = authorizedWindow(event);
  const result = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
  return result.canceled || result.filePaths.length !== 1 ? null : approveFolder(event.sender, await directory(result.filePaths[0]));
});
ipcMain.handle('project:drop', async (event, candidate: unknown) => {
  authorizedWindow(event);
  return approveFolder(event.sender, await directory(candidate));
});

let engineerBusy = false;
ipcMain.handle('engineer:run', async (event, payload: unknown) => {
  const window = authorizedWindow(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).sort().join(',') !== 'brief,folder') throw new Error('Invalid engineer request.');
  const { folder, brief } = payload as { folder: unknown; brief: unknown };
  if (typeof folder !== 'string' || !approvedFolders.get(event.sender)?.has(folder) ||
      typeof brief !== 'string' || !brief.trim() || Buffer.byteLength(brief) > 16000) throw new Error('Invalid engineer request.');
  if (engineerBusy) throw new Error('An engineer request is already running.');
  engineerBusy = true;
  try {
    const current = await directory(folder);
    if (current.path !== folder) throw new Error('Project folder has changed.');
    const result = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Confirm Engineer run',
      message: 'Run Engineer on this project?', detail: `Project: ${current.name}\nPath: ${current.path}\n\nBrief:\n${brief}\n\nThe brief and committed candidate source (src/index.js) and test (test/index.js) will be sent to local Ollama. The project's build and test scripts will execute in Docker.`,
      buttons: ['Cancel', 'Run Engineer'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (result.response !== 1) return null;
    const confirmed = await directory(folder);
    if (confirmed.path !== folder) throw new Error('Project folder has changed.');
    return await engineer(folder, brief);
  } finally { engineerBusy = false; }
});

let busy = false;
ipcMain.handle('pm:ask', async (event, payload: unknown) => {
  authorizedWindow(event);
  const turns = validateTurns(payload);
  if (turns[turns.length - 1].role !== 'user') throw new Error('Invalid conversation history.');
  if (busy) throw new Error('A local PM request is already running.');
  busy = true;
  try { return await askPM(turns); } finally { busy = false; }
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#f7f7f4',
    title: 'Ensemble',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  void window.loadFile(path.join(__dirname, '../dist/index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
