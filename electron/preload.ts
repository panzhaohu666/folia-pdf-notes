import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge } from './model'

const api: Bridge = {
  theme: () => ipcRenderer.invoke('theme'),
  setTheme: value => ipcRenderer.invoke('theme', value),
  open: mode => ipcRenderer.invoke('open', mode),
  dropped: file => ipcRenderer.invoke('open', 'drop', webUtils.getPathForFile(file)),
  activate: id => ipcRenderer.invoke('activate', id),
  save: book => ipcRenderer.invoke('save', book),
  saveOnExit: book => ipcRenderer.sendSync('exit-save', book),
  exportFile: format => ipcRenderer.invoke('export', format),
  importFile: () => ipcRenderer.invoke('import'),
}
contextBridge.exposeInMainWorld('folia', api)
