import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('localPM', {
  ask: (turns: unknown) => ipcRenderer.invoke('pm:ask', turns),
});
