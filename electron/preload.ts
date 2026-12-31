import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge } from './model'

const api: Bridge = {
  theme: () => ipcRenderer.invoke('theme'),
  setTheme: value => ipcRenderer.invoke('theme', value),
  open: (slot, mode, id) => ipcRenderer.invoke('open', slot, mode, id),
  dropped: (slot, file) => ipcRenderer.invoke('open', slot, 'drop', webUtils.getPathForFile(file)),
  activate: (slot, id, total, cover) => ipcRenderer.invoke('activate', slot, id, total, cover),
  release: slot => ipcRenderer.invoke('release', slot),
  shelf: () => ipcRenderer.invoke('shelf'),
  save: (slot, book) => ipcRenderer.invoke('save', slot, book),
  saveOnExit: (slot, book) => ipcRenderer.sendSync('exit-save', slot, book),
  exportFile: (slot, format, chapters, layouts) => ipcRenderer.invoke('export', slot, format, chapters, layouts),
  confirmPdf: () => ipcRenderer.invoke('confirm-pdf'),
  savePdf: (slot,id,bytes) => ipcRenderer.invoke('save-pdf',slot,id,bytes),
  importFile: () => ipcRenderer.invoke('import'),
  sync: config => ipcRenderer.invoke('sync',config),
  checkDav:config=>ipcRenderer.invoke('check-dav',config),
  lastSync:()=>ipcRenderer.invoke('last-sync'),
  languages:()=>ipcRenderer.invoke('languages'),
  aiMap:(id,remove)=>ipcRenderer.invoke('ai-map',id,remove),
  aiProfile:config=>ipcRenderer.invoke('ai-profile',config),
  aiActivity:(id,running)=>ipcRenderer.send('ai-activity',id,running),
  confirmLeaveAi:id=>ipcRenderer.sendSync('ai-confirm-leave',id),
  cancelAi:id=>ipcRenderer.invoke('ai-cancel',id),
  async generateAi(id,config,pages,chapters,progress) {
    function update(_:Electron.IpcRendererEvent,doc:string,done:number,total:number) {
      if(doc===id) progress(done,total)
    }
    ipcRenderer.on('ai-progress',update)
    try {return await ipcRenderer.invoke('ai-generate',id,config,pages,chapters)}
    finally {ipcRenderer.removeListener('ai-progress',update)}
  },
  ocrIndex:(id,data)=>ipcRenderer.invoke('ocr-index',id,data),
  recognize: (config,image) => ipcRenderer.invoke('recognize',config,image),
}
contextBridge.exposeInMainWorld('folia', api)
