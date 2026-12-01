import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('projectFolder', {
  choose: () => ipcRenderer.invoke('folder:choose'),
  drop: (file: File) => ipcRenderer.invoke('folder:drop', webUtils.getPathForFile(file)),
});

contextBridge.exposeInMainWorld('localEngineer', {
  run: (request: unknown) => ipcRenderer.invoke('engineer:run', request),
  apply: (token: unknown) => ipcRenderer.invoke('engineer:apply', token),
});

contextBridge.exposeInMainWorld('systemClipboard', {
  writeText: (text: unknown) => ipcRenderer.invoke('clipboard:write', text),
});

contextBridge.exposeInMainWorld('savedState', {
  load: () => ipcRenderer.invoke('state:load'),
  save: (state: unknown) => ipcRenderer.invoke('state:save', state),
});

contextBridge.exposeInMainWorld('localPM', {
  ask: (turns: unknown) => ipcRenderer.invoke('pm:ask', turns),
});
