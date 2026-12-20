'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('yuke', {
  call: (action, value) => ipcRenderer.invoke('widget', action, value),
  subscribe: callback => ipcRenderer.on('state', (_event, state) => callback(state)),
  onLog: callback => ipcRenderer.on('show-log', () => callback()),
  onDisarm: callback => ipcRenderer.on('disarm', () => callback()),
  resize: (width, height) => ipcRenderer.send('resize-widget', width, height)
});
