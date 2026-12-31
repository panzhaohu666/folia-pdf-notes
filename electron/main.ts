import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, session } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { atomicWrite, Library } from './library'
import { type Book, type Theme, type Format, type Slot, exportNotes, validate } from './model'
import { type Chapter, exportOutline } from './outline'
import { Shelf } from './shelf'
import { metadata } from './backup'
import { indexFile } from './ocrIndex'
import { AiMaps } from './aiService'
import { AiCredentials } from './aiCredentials'
import type { AiSettings } from './aiMap'
import { apiOcr, checkWebDav, syncWebDav } from './services'
import { windowsOcr, ocrLanguages } from './windowsOcr'
import type { DavConfig, OcrConfig } from './model'

const dev = !app.isPackaged && process.env.FOLIA_DEV_URL
const root = process.env.PDFNOTES_DATA || app.getPath('userData')
mkdirSync(root, { recursive: true })
app.setPath('userData', root)
app.setAppUserModelId('org.folia.pdfnotes')
protocol.registerSchemesAsPrivileged([{ scheme: 'folia', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true
} }])
const library = new Library(join(root, 'notes'))
const settings = join(root, 'settings.json')
let prefs: { theme: Theme, last?: string, lastSync?:string } = { theme: 'light' }
if (existsSync(settings)) {
  try {
    const data = JSON.parse(readFileSync(settings, 'utf8'))
    if (data.theme === 'dark') prefs.theme = 'dark'
    if (typeof data.last === 'string') prefs.last = data.last
    if (typeof data.lastSync==='string' && Number.isFinite(Date.parse(data.lastSync))) prefs.lastSync=data.lastSync
  } catch (error) { console.warn('无法加载阅读设置', error) }
}
function remember() { atomicWrite(settings, JSON.stringify(prefs)) }

let window: BrowserWindow
const shelf = new Shelf(root)
const aiMaps = new AiMaps(root,(url,init)=>net.fetch(url,init))
// 正文提取在渲染进程，请求在主进程。两段都需要在用户离开前提醒。
const generating = new Set<string>()
function confirmStopAi(quit:boolean) {
  return dialog.showMessageBoxSync(window,{
    type:'warning',title:'AI 导图正在生成',
    message:quit?'关闭页笺会中断 AI 导图生成，仍要退出吗？':'离开此页面会中断 AI 导图生成，仍要离开吗？',
    detail:'本次进度无法续传，已保存的导图不受影响。已发出的请求可能产生费用。',
    buttons:['继续生成',quit?'停止并退出':'停止并离开'],defaultId:0,cancelId:0
  })===1
}
const current = new Map<Slot,string>()
function checkSlot(slot:Slot) {
  if (slot !== 0 && slot !== 1) throw Error('阅读栏无效')
}
function activeBooks() {
  return [...current.values()].map(id => library.load(id,'').book)
}
const pageCounts = new Map<string, number>()
const pending = new Map<Slot,{ path: string, book: Book }>()

function handleFiles() {
  ipcMain.handle('theme', (_, value) => {
    if (value === 'light' || value === 'dark') {
      prefs.theme = value
      remember()
    }
    return prefs.theme
  })
  ipcMain.handle('check-dav',(_,config:DavConfig)=>checkWebDav(config))
  ipcMain.handle('last-sync',()=>prefs.lastSync)
  let syncing = false
  ipcMain.handle('sync',async (_,config:DavConfig)=>{
    if (syncing) throw Error('正在同步中')
    syncing = true
    try {
      const count = await syncWebDav(library,config,pageCounts)
      for (const b of library.all()) shelf.track(b)
      prefs.lastSync=new Date().toISOString()
      remember()
      return { count,books:activeBooks() }
    } finally { syncing = false }
  })
  function aiPages(id:string) {
    const total=pageCounts.get(id)
    if(!total || ![...current.values()].includes(id)) throw Error('请重新打开文档')
    return total
  }
  ipcMain.handle('ai-map',(_,id:string,remove?:boolean)=>{
    const total=aiPages(id)
    if(remove===true) {aiMaps.delete(id);return null}
    return aiMaps.load(id,total)
  })
  ipcMain.on('ai-activity',(_,id:string,running:boolean)=>{
    if(running===true && [...current.values()].includes(id)) generating.add(id)
    else if(running===false) generating.delete(id)
  })
  ipcMain.on('ai-confirm-leave',(event,id:string)=>{
    const leave=!generating.has(id) || confirmStopAi(false)
    if(leave) aiMaps.cancel(id)
    event.returnValue=leave
  })
  ipcMain.handle('ai-cancel',(_,id:string)=>aiMaps.cancel(id))
  const credentials=new AiCredentials(root,process.platform==='win32' ? safeStorage : undefined)
  ipcMain.handle('ai-profile',(_,input?:AiSettings|null)=>credentials.profile(input))
  ipcMain.handle('ai-generate',async (event,id:string,input:AiSettings,pages:string[],chapters:Chapter[])=>{
    const total=aiPages(id)
    const config=await credentials.resolve(input)
    if(!generating.has(id) || event.sender.isDestroyed()) return null
    return aiMaps.generate(id,total,pages,chapters,config,async summary=>{
      const result=await dialog.showMessageBox(window,{
        type:'question',title:'生成 AI 导图',message:'确认发送文档正文？',
        detail:'接口地址：'+summary.url+'\n模型：'+config.model.trim()+'\n约 '+summary.chapters+' 章、'+summary.characters+' 个字符，分 '+summary.batches+
          ' 批请求。\n\n文档正文会发送到该地址；批注、图片、书签和笔记不会发送。\n仅在信任该服务并有权分享正文时继续。',
        buttons:['取消','确认生成'],defaultId:0,cancelId:0
      })
      return result.response===1 && !event.sender.isDestroyed() && [...current.values()].includes(id)
    },(done,count)=>{
      if(!event.sender.isDestroyed()) event.sender.send('ai-progress',id,done,count)
    })
  })
  ipcMain.handle('languages',()=>ocrLanguages())
  ipcMain.handle('ocr-index',(_,id:string,data)=>{
    const total=pageCounts.get(id)
    if(!total||![...current.values()].includes(id)) throw Error('请重新打开文档')
    return indexFile(root,id,total,data)
  })
  ipcMain.handle('recognize',(_,config:OcrConfig,image:string)=>{
    if (!config || config.mode === 'off') throw Error('请先在设置中开启 OCR')
    if (typeof image !== 'string' || image.length > 16*1024*1024 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)) throw Error('请重新框选有效图片')
    return config.mode === 'windows' ? windowsOcr(image,config.language) : apiOcr(config,image)
  })
  ipcMain.handle('shelf', () => shelf.list())
  ipcMain.handle('release', (_,slot:Slot) => {
    checkSlot(slot)
    const id=current.get(slot)
    if(id) aiMaps.cancel(id)
    current.delete(slot)
    pending.delete(slot)
  })
  ipcMain.handle('open', async (_, slot:Slot, mode, input?: string) => {
    checkSlot(slot)
    let path = input
    if (mode === 'choose') {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'], filters: [{ name:'PDF 与 EPUB 文档', extensions:['pdf','epub'] }]
      })
      path = result.filePaths[0]
    } else if (mode === 'last') path = prefs.last
    else if (mode === 'recent' && input) path = shelf.path(input)
    else if (mode !== 'drop') throw new Error('未知的打开方式')
    if (!path) return null
    if (!['.pdf','.epub'].includes(extname(path).toLowerCase()) || /^[\\/]{2}/.test(path)) throw new Error('请选择本机 PDF 或 EPUB 文件')
    if (!existsSync(path)) throw new Error('找不到文档，请重新选择文件')
    const bytes = await readFile(path)
    const id = createHash('sha256').update(bytes).digest('hex')
    if (current.get(slot === 0 ? 1 : 0) === id) throw Error('另一栏已打开此文档，请选择不同的文档')
    const name = basename(path)
    const { book, recovered } = library.load(id, name)
    const next = { ...book, name }
    pending.set(slot,{ path,book:next })
    return { book:next, recovered, data:new Uint8Array(bytes) }
  })
  ipcMain.handle('activate', (_, slot:Slot, id:string, total:number, cover?:string) => {
    checkSlot(slot)
    const next = pending.get(slot)
    if (!next || next.book.id !== id) throw new Error('请重新打开文档')
    if (current.get(slot === 0 ? 1 : 0) === id) throw Error('另一栏已打开此文档')
    const repaired = library.checkPages(next.book, total)
    pageCounts.set(id, total)
    shelf.register(repaired ?? next.book, next.path,total,cover)
    if (slot === 0) {
      prefs.last = next.path
      remember()
    }
    const previous=current.get(slot)
    if(previous && previous!==id) aiMaps.cancel(previous)
    current.set(slot,id)
    pending.delete(slot)
    return repaired
  })
  function save(slot:Slot, book: Book) {
    const id = current.get(slot)
    if (!id) throw new Error('尚未打开文档')
    library.save(validate(book, id))
    shelf.track(book)
  }
  ipcMain.handle('save', (_, slot:Slot, book:Book) => save(slot,book))
  ipcMain.on('exit-save', (event, slot:Slot, book:Book) => {
    try { save(slot,book); event.returnValue = true }
    catch (e) { console.error(e); event.returnValue = false }
  })
  ipcMain.handle('export', async (_,slot:Slot,format:Format,chapters:Chapter[],layouts) => {
    if (!['md','tsv','json','opml','html'].includes(format)) throw new Error('未知的导出格式')
    const id = current.get(slot)
    const book = id ? library.load(id,'').book : null
    if (!Array.isArray(chapters) || chapters.some(c => !c || !Number.isSafeInteger(c.page) ||
        c.page < 1 || typeof c.title !== 'string' || !Number.isSafeInteger(c.depth))) throw Error('目录无效')
    if (format !== 'json' && !book) throw new Error('请先打开文档')
    const data = format === 'json' ? JSON.stringify({version:1,books:library.all(),
      ...metadata({shelf:shelf.list(),layouts})},null,2) :
      format === 'opml' || format === 'html' ? exportOutline(book!,chapters,format) : exportNotes(book!, format)
    const name = format === 'json' ? 'Folia-全部笔记' : book!.name.replace(/\.(pdf|epub)$/i, '')
    const result = await dialog.showSaveDialog(window, {
      defaultPath: name + '.' + format, filters: [{ name: format.toUpperCase(), extensions: [format] }]
    })
    if (result.canceled || !result.filePath) return false
    if (extname(result.filePath).toLowerCase() !== '.' + format) throw new Error('导出文件扩展名不匹配')
    await writeFile(result.filePath, data, 'utf8')
    return true
  })
  ipcMain.handle('confirm-pdf',async ()=> {
    const result=await dialog.showMessageBox(window,{type:'warning',title:'确认导出副本',
      message:'此文档包含表单或签名。导出副本会使签名失效，表单可能丢失或无法编辑。原件保持不变。',
      buttons:['取消','继续导出'],defaultId:0,cancelId:0})
    return result.response===1
  })
  ipcMain.handle('save-pdf',async (_,slot:Slot,id:string,bytes:Uint8Array)=>{
    if (!current.has(slot)||current.get(slot)!==id||!(bytes instanceof Uint8Array)||
      Buffer.from(bytes.subarray(0,5)).toString()!=='%PDF-') throw Error('无效的 PDF 导出')
    const name=basename(shelf.path(id)).replace(/\.pdf$/i,'')
    const result=await dialog.showSaveDialog(window,{defaultPath:name+'-批注.pdf',filters:[{name:'PDF 文档',extensions:['pdf']}]})
    if(result.canceled || !result.filePath) return false
    if(extname(result.filePath).toLowerCase()!=='.pdf') throw Error('请使用 .pdf 扩展名')
    try {await writeFile(result.filePath,bytes,{flag:'wx',flush:true})}
    catch(e){
      if((e as NodeJS.ErrnoException).code==='EEXIST') throw Error('不能覆盖原件或已有文件，请另选新文件名')
      throw e
    }
    return true
  })
  ipcMain.handle('import', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'], filters: [{ name: '页笺备份', extensions: ['json'] }]
    })
    if (result.canceled) return null
    const raw = await readFile(result.filePaths[0], 'utf8')
    const {shelf:items,layouts} = metadata(JSON.parse(raw))
    const count = library.restore(raw, pageCounts)
    shelf.restore(items)
    for (const b of library.all()) shelf.track(b)
    return { count, books:activeBooks(),layouts }
  })
}

async function start() {
  Menu.setApplicationMenu(null)
  const dist = resolve(__dirname, '../dist')
  protocol.handle('folia', req => {
    const url = new URL(req.url)
    const path = resolve(dist, '.' + decodeURIComponent(url.pathname))
    if (url.host !== 'reader' || !path.startsWith(dist + sep)) return new Response(null, { status: 403 })
    return net.fetch(pathToFileURL(path).href)
  })
  session.defaultSession.webRequest.onBeforeRequest(({ url,method,webContentsId,frame }, reply) => {
    const localDev = dev && (url.startsWith(dev) || url.startsWith(dev.replace('http:', 'ws:')))
    // net.fetch 同样经过默认会话。只允许主进程当前已确认的请求，渲染层继续离线。
    const ai = !webContentsId && !frame && method==='POST' && aiMaps.allows(url)
    reply({ cancel: /^(https?|wss?|ftp):/i.test(url) && !localDev && !ai })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _p, reply) => reply(false))
  handleFiles()
  window = new BrowserWindow({
    width: 1440, height: 960, minWidth: 900, minHeight: 640, backgroundColor: '#f5f6f5',
    title: '页笺 Folia', show: false, icon: join(__dirname, '../dist/folia.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.js'), sandbox: true,
      contextIsolation: true, nodeIntegration: false, spellcheck: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, {
      message: '存在未保存的修改，仍要关闭吗？', buttons: ['返回', '放弃修改'], cancelId: 0
    })
    if (choice === 1) event.preventDefault()
  })
  window.on('close',event=>{
    if(!generating.size) return
    if(!confirmStopAi(true)) {event.preventDefault();return}
    for(const id of generating) aiMaps.cancel(id)
  })
  window.webContents.on('did-start-navigation',details=>{
    if(!details.isMainFrame || details.isSameDocument) return
    generating.clear()
    for(const id of current.values()) aiMaps.cancel(id)
  })
  window.webContents.on('destroyed',()=>{for(const id of current.values()) aiMaps.cancel(id)})
  window.once('ready-to-show', () => window.show())
  await window.loadURL(dev || 'folia://reader/index.html')
  console.log('页笺窗口已加载')
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { window?.restore(); window?.focus() })
  app.whenReady().then(start).catch(e => { console.error(e); app.exit(1) })
  app.on('window-all-closed', () => app.quit())
}
