import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { _electron as electron } from 'playwright-core'

// 仅使用测试者明确传入的文档，单独创建数据目录，避免覆盖已有笔记。
if (!process.env.FOLIA_TEST_PDF) throw Error('请先指定 FOLIA_TEST_PDF，选择正文带文字层的 PDF')
const source = resolve(process.env.FOLIA_TEST_PDF)
const page = Number(process.env.FOLIA_TEST_PAGE || 1)
mkdirSync('.test-data', { recursive: true })
const profile = resolve(mkdtempSync('.test-data/reader-'))
const start = () => electron.launch({
  args: ['.'], env: { ...process.env, PDFNOTES_DATA: profile, FOLIA_DEV_URL: '' }
})
let app = await start()
try {
  const win = await app.firstWindow()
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
  for (const ext of ['md','tsv','json']) {
    await app.evaluate(({dialog}, output) => {
      dialog.showSaveDialog = async () => ({canceled:false,filePath:output})
    },join(profile,'test.'+ext))
    await win.locator('.menu-wrap > button').click()
    await win.getByText(({md:'Markdown 笔记',tsv:'Anki TSV',json:'备份全部笔记'})[ext],{exact:true}).click()
    await win.locator('.veil').waitFor({state:'hidden'})
  }
  assert.ok(readFileSync(join(profile,'test.md'),'utf8').includes(`第 ${page} 页`))
  assert.equal(readFileSync(join(profile,'test.tsv'),'utf8').trim().split('\n').at(-1).split('\t').length,3)
  const backup = JSON.parse(readFileSync(join(profile,'test.json'),'utf8'))
  assert.deepEqual(backup.books[0].bookmarks,[page])
  await app.close()
  app = await start()
  const reopened = await app.firstWindow()
  await reopened.locator('.mark.highlight').first().waitFor({timeout:30000})
  assert.equal(await reopened.locator('form input').inputValue(),String(page))
  await reopened.getByTitle('移除当前页书签').waitFor()
  assert.deepEqual(errors,[])
  assert.ok(readdirSync(join(profile,'notes')).some(f=>f.endsWith('.pdfnotes.json')))
  console.log('桌面端打开、定位、缩放、标注、导出、重启恢复测试通过')
} finally { await app.close() }
