import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { _electron as electron } from 'playwright-core'

// 仅使用测试者明确传入的文档，单独创建数据目录，避免覆盖已有笔记。
if (!process.env.FOLIA_TEST_PDF) throw Error('请先指定 FOLIA_TEST_PDF，选择正文带文字层的 PDF')
const source = resolve(process.env.FOLIA_TEST_PDF)
const page = Number(process.env.FOLIA_TEST_PAGE || 1)
mkdirSync('.test-data', { recursive: true })
const profile = resolve(mkdtempSync('.test-data/reader-'))
const executablePath = process.env.FOLIA_TEST_EXE
const start = () => electron.launch({
  executablePath, args: executablePath ? [] : ['.'],
  env: { ...process.env, PDFNOTES_DATA: profile, FOLIA_DEV_URL: '' }
})
let app = await start()
try {
  const win = await app.firstWindow()
  win.setDefaultTimeout(12000)
  assert.equal(await app.evaluate(({app}) => app.isPackaged), !!executablePath)
  const errors = []
  win.on('pageerror', e => errors.push(e.message))
  await win.getByRole('button', { name:/打开 PDF/ }).waitFor()
  // 替换系统文件选择交互，保留真实 IPC、磁盘读写以及 PDF.js 和 React。
  await app.evaluate(({dialog}, input) => {
    dialog.showOpenDialog = async () => ({ canceled:false, filePaths:[input] })
  },source)
  await win.locator('.welcome button').click()
  const field = win.locator('form input')
  await field.fill(String(page), {timeout:30000})
  await field.press('Enter')
  const sheet = win.locator(`[data-page="${page}"]`)
  await sheet.locator('canvas[data-rendered]').waitFor({timeout:30000})
  assert.equal(await field.inputValue(),String(page))
  await win.getByTitle('添加书签').click()
  await sheet.locator('.textLayer span').first().waitFor()
  await sheet.locator('.textLayer').evaluate(layer => {
    const text = [...layer.querySelectorAll('span')].find(span => span.textContent.trim().length >= 5)
    if (!text) throw Error('测试页缺少可选的长文本')
    const range = document.createRange()
    range.setStart(text.firstChild,0)
    range.setEnd(text.firstChild,5)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    text.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await win.locator('.selection').waitFor()
  await win.keyboard.press('h')
  await sheet.locator('.mark.highlight').first().waitFor()
  const coords = () => sheet.evaluate(el => {
    const rect = el.querySelector('.mark').getBoundingClientRect()
    const base = el.getBoundingClientRect()
    return [(rect.x-base.x)/base.width,(rect.y-base.y)/base.height,rect.width/base.width,rect.height/base.height]
  })
  const before = await coords()
  await win.getByTitle('放大').click()
  await sheet.locator('canvas[data-rendered]').waitFor()
  const after = await coords()
  assert.ok(before.every((n,i) => Math.abs(n - after[i]) < 0.001))
  assert.ok(await win.locator('.paper').count() < 15)
  await win.getByTitle('思维导图').click()
  await win.locator('.map-node[data-kind="note"]').click()
  await sheet.locator('.mark.active').first().waitFor()
  for (const ext of ['md','tsv','json','html','opml']) {
    await app.evaluate(({dialog}, output) => {
      dialog.showSaveDialog = async () => ({canceled:false,filePath:output})
    },join(profile,'test.'+ext))
    await win.locator('.menu-wrap > button').click()
    await win.getByText(({md:'Markdown 笔记',tsv:'Anki TSV',json:'备份全部笔记',
      html:'HTML 笔记',opml:'OPML 大纲'})[ext],{exact:true}).click()
    await win.locator('.veil').waitFor({state:'hidden'})
  }
  assert.ok(readFileSync(join(profile,'test.md'),'utf8').includes(`第 ${page} 页`))
  assert.equal(readFileSync(join(profile,'test.tsv'),'utf8').trim().split('\n').at(-1).split('\t').length,3)
  const backup = JSON.parse(readFileSync(join(profile,'test.json'),'utf8'))
  assert.deepEqual(backup.books[0].bookmarks,[page])
  assert.match(readFileSync(join(profile,'test.html'),'utf8'),/<article /)
  assert.match(readFileSync(join(profile,'test.opml'),'utf8'),/<opml version="2.0">/)
  console.log('已核对文档、标记和五种导出', executablePath ? '打包版' : '开发版')

  const term = process.env.FOLIA_TEST_QUERY
  if (term) {
    await win.keyboard.press('Control+f')
    await win.locator('#search').fill(term)
    const first = win.locator('.result').first()
    await first.waitFor({timeout:30000})
    await first.click()
    const match = win.locator('.match').first()
    await match.waitFor()
    const scroller = win.locator('.scroller')
    const origin = await scroller.evaluate(el => el.scrollTop)
    const resultPage = await match.evaluate(el => Number(el.closest('.paper').dataset.page))
    const height = await match.evaluate(el => el.closest('.paper').getBoundingClientRect().height)
    await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
    await match.waitFor({state:'detached'})
    // 手动滚回命中页下方，预渲染上一页时不应被强制拉回命中处。
    const position = await scroller.evaluate((el, y) => {
      el.scrollTop = y
      return el.scrollTop
    },origin + height * 0.6)
    await match.waitFor()
    const actual = await scroller.evaluate(el => el.scrollTop)
    console.log('搜索结果页、原位置、预期、实际', resultPage,origin,position,actual)
    assert.ok(Math.abs(actual-position) < 2, '命中页重新挂载导致滚动回跳')
    await first.click()
    await win.waitForFunction(y => Math.abs(document.querySelector('.scroller').scrollTop - y) < 2, origin)
    await win.getByTitle('清除').click()
    await match.waitFor({state:'detached'})
    await win.locator('.note-body').first().click()
    await sheet.locator('.mark.highlight').first().waitFor()
  }
  const total = Number((await win.locator('form').innerText()).split('/').at(-1))
  assert.ok(Number.isInteger(total) && total >= page)
  const invalid = structuredClone(backup)
  invalid.books[0].bookmarks.push(total + 1)
  const bad = join(profile,'out-of-range.json')
  writeFileSync(bad, JSON.stringify(invalid))
  async function restore(path) {
    await app.evaluate(({dialog}, file) => {
      dialog.showOpenDialog = async () => ({ canceled:false, filePaths:[file] })
    },path)
    await win.locator('.menu-wrap > button').click()
    await win.getByText('导入 JSON 备份',{exact:true}).click()
  }
  await restore(bad)
  await win.getByText(/页码与文档不符/).waitFor()
  await win.locator('.mark.highlight').first().click()
  await win.getByTitle('删除批注').click()
  await win.locator('.mark.highlight').first().waitFor({state:'detached'})
  await restore(join(profile,'test.json'))
  await sheet.locator('.mark.highlight').first().waitFor()
  await win.getByTitle('切换深色').click()
  // 缩放后立即请求关闭，覆盖延迟保存尚未触发的路径。
  await win.getByTitle('放大').click()
  const zoom = await win.locator('.percent').innerText()
  await app.close()
  app = await start()
  const reopened = await app.firstWindow()
  await reopened.locator('.mark.highlight').first().waitFor({timeout:30000})
  assert.equal(await reopened.locator('form input').inputValue(),String(page))
  await reopened.getByTitle('移除当前页书签').waitFor()
  assert.equal(await reopened.locator('.percent').innerText(),zoom)
  assert.equal(await reopened.locator('main').getAttribute('data-theme'),'dark')
  assert.equal(await reopened.locator('.card').count(),1)
  if (process.env.FOLIA_TEST_SECOND_PDF) {
    // 通过 Chromium 的原生文件拖放事件传递本地路径，普通 DOM File 没有磁盘路径。
    const session = await reopened.context().newCDPSession(reopened)
    const initialEntries = await reopened.locator('.navigation .entry').count()
    async function drop(file) {
      const data = { items:[], files:[resolve(file)], dragOperationsMask:1 }
      for (const type of ['dragEnter','dragOver','drop']) {
        await session.send('Input.dispatchDragEvent',{type,x:145,y:160,data})
      }
    }
    await drop(process.env.FOLIA_TEST_SECOND_PDF)
    await reopened.locator('.mark.highlight').first().waitFor({state:'detached',timeout:30000})
    await reopened.locator('[data-page="1"] canvas[data-rendered]').waitFor()
    assert.equal(await reopened.locator('.navigation').count(),1,'切换文档后重复显示旧目录')
    assert.equal(await reopened.locator('.scroller').count(),1)
    assert.equal(await reopened.locator('.card').count(),0)
    await drop(source)
    await reopened.locator('.mark.highlight').first().waitFor({timeout:30000})
    assert.equal(await reopened.locator('.navigation').count(),1)
    assert.equal(await reopened.locator('.navigation .entry').count(),initialEntries)
    assert.equal(await reopened.locator('.card').count(),1)
    await reopened.getByTitle('双文档并排').click()
    const right = reopened.locator('.pane[data-slot="1"]')
    await right.getByTitle('书库').click()
    await right.locator('.shelf-item').filter({hasText:backup.books[0].name.replace(/\.pdf$/i,'')}).first().click()
    await right.getByText(/另一栏已打开/).waitFor()
    await right.getByTitle('书库').click()
    await right.locator('.shelf-item').last().click()
    await right.locator('canvas[data-rendered]').first().waitFor()
    assert.equal(await right.locator('.mark').count(),0)
    assert.equal(await reopened.locator('.pane[data-slot="0"] form input').inputValue(),String(page))
    await right.getByTitle('关闭右侧文档').click()
    await right.waitFor({state:'detached'})
    console.log('来回拖入两份 PDF，目录和笔记独立，书库与并排通过',initialEntries)
  }
  await reopened.getByTitle('设置',{exact:true}).click()
  assert.equal(await reopened.getByLabel('识别方式').inputValue(),'off')
  assert.equal(await reopened.getByLabel('目录地址').inputValue(),'')
  await reopened.getByTitle('关闭设置').click()
  await reopened.getByTitle('手写',{exact:true}).click()
  const writing = reopened.locator('.paper[data-page="'+page+'"] .ink-layer.writing')
  const box = await writing.boundingBox()
  const view = await reopened.locator('.scroller').boundingBox()
  const x = Math.max(box.x,view.x)+60, y = Math.max(box.y,view.y)+54
  await reopened.mouse.move(x,y)
  await reopened.mouse.down()
  await reopened.mouse.move(x+42,y+18,{steps:8})
  await reopened.mouse.up()
  await reopened.locator('.ink polyline').waitFor()
  await reopened.getByTitle('结束手写').click()
  await reopened.keyboard.press('Control+z')
  await reopened.locator('.mark.ink').waitFor({state:'detached'})
  assert.equal(await reopened.locator('.card').count(),1)
  assert.deepEqual(errors,[])
  assert.ok(readdirSync(join(profile,'notes')).some(f=>f.endsWith('.pdfnotes.json')))
  console.log('桌面端打开、定位、缩放、标注、导出、重启恢复测试通过')
} finally { await app.close() }
