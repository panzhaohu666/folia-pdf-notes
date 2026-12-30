import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { atomicWrite, Library } from './library'
import { type Book, type Theme, type Format, exportNotes, validate } from './model'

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
let prefs: { theme: Theme, last?: string } = { theme: 'light' }
if (existsSync(settings)) {
  try {
    const data = JSON.parse(readFileSync(settings, 'utf8'))
    if (data.theme === 'dark') prefs.theme = 'dark'
    if (typeof data.last === 'string') prefs.last = data.last
  } catch (error) { console.warn('无法加载阅读设置', error) }
}
function remember() { atomicWrite(settings, JSON.stringify(prefs)) }

let window: BrowserWindow
let current = ''
const pageCounts = new Map<string, number>()
let pending: { path: string, book: Book } | undefined

function handleFiles() {
  ipcMain.handle('theme', (_, value) => {
    if (value === 'light' || value === 'dark') {
      prefs.theme = value
      remember()
    }
    return prefs.theme
  })
  ipcMain.handle('open', async (_, mode, path?: string) => {
    if (mode === 'choose') {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'], filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
      })
      path = result.filePaths[0]
    } else if (mode === 'last') path = prefs.last
    else if (mode !== 'drop') throw new Error('未知的打开方式')
    if (!path) return null
    if (extname(path).toLowerCase() !== '.pdf' || /^[\\/]{2}/.test(path)) throw new Error('请选择本机 PDF 文件')
    if (!existsSync(path)) throw new Error('找不到 PDF，请重新选择文件')
    const bytes = await readFile(path)
    const id = createHash('sha256').update(bytes).digest('hex')
    const name = basename(path)
    const { book, recovered } = library.load(id, name)
    pending = { path, book: { ...book, name } }
    return { book: pending.book, recovered, data: new Uint8Array(bytes) }
  })
  ipcMain.handle('activate', (_, id, total: number) => {
    if (!pending || pending.book.id !== id) throw new Error('请重新打开文档')
    const repaired = library.checkPages(pending.book, total)
    pageCounts.set(id, total)
    prefs.last = pending.path
    remember()
    current = id
    pending = undefined
    return repaired
  })
  function save(book: Book) {
    if (!current) throw new Error('尚未打开文档')
    library.save(validate(book, current))
  }
  ipcMain.handle('save', (_, book) => save(book))
  ipcMain.on('exit-save', (event, book) => {
    try { save(book); event.returnValue = true }
    catch (e) { console.error(e); event.returnValue = false }
  })
  ipcMain.handle('export', async (_, format: Format) => {
    if (!['md', 'tsv', 'json'].includes(format)) throw new Error('未知的导出格式')
    const book = current ? library.load(current, basename(prefs.last!)).book : null
    if (format !== 'json' && !book) throw new Error('请先打开 PDF')
    const data = format === 'json' ? library.backup() : exportNotes(book!, format)
    const name = format === 'json' ? 'Folia-全部笔记' : book!.name.replace(/\.pdf$/i, '')
    const result = await dialog.showSaveDialog(window, {
      defaultPath: name + '.' + format, filters: [{ name: format.toUpperCase(), extensions: [format] }]
    })
    if (result.canceled || !result.filePath) return false
    if (extname(result.filePath).toLowerCase() !== '.' + format) throw new Error('导出文件扩展名不匹配')
    await writeFile(result.filePath, data, 'utf8')
    return true
  })
  ipcMain.handle('import', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'], filters: [{ name: '页笺备份', extensions: ['json'] }]
    })
    if (result.canceled) return null
    const count = library.restore(await readFile(result.filePaths[0], 'utf8'), pageCounts)
    return { count, book: current ? library.load(current, basename(prefs.last!)).book : undefined }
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
  session.defaultSession.webRequest.onBeforeRequest(({ url }, reply) => {
    const localDev = dev && (url.startsWith(dev) || url.startsWith(dev.replace('http:', 'ws:')))
    reply({ cancel: /^(https?|wss?|ftp):/i.test(url) && !localDev })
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
