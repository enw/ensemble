import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('projectFolder', {
  choose: () => ipcRenderer.invoke('project:choose'),
  drop: (file: File) => ipcRenderer.invoke('project:drop', webUtils.getPathForFile(file)),
});

contextBridge.exposeInMainWorld('localPM', {
  ask: (turns: unknown) => ipcRenderer.invoke('pm:ask', turns),
});
