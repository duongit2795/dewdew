const { contextBridge, ipcRenderer } = require('electron')

const EVENTS = ['state', 'data', 'focus-address', 'open-find', 'find-result']

contextBridge.exposeInMainWorld('browser', {
  send: (name, ...args) => ipcRenderer.send('command', name, ...args),
  query: (name, ...args) => ipcRenderer.invoke('query', name, ...args),
  on: (event, callback) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_event, value) => callback(value))
  }
})
