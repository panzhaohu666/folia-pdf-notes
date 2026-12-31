import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
const executablePath=process.env.FOLIA_TEST_EXE
const app=await electron.launch({args:executablePath?[]:['.'],executablePath,
  env:{...process.env,PDFNOTES_DATA:resolve(mkdtempSync('.test-data/language-')),FOLIA_DEV_URL:''}})
try{
  const w=await app.firstWindow()
  await w.getByTitle('设置',{exact:true}).click()
  await w.getByLabel('识别方式').selectOption('windows')
  const language=w.getByLabel('识别语言')
  await language.locator('option').nth(1).waitFor({state:'attached'})
  const tags=await language.locator('option').evaluateAll(opts=>opts.map(o=>o.value))
  assert.ok(tags.some(t=>/^zh-/.test(t))||await w.getByText(/未安装中文 OCR/).isVisible())
  for(const tag of tags.filter(t=>/^(zh|en)-/.test(t))){
    await language.selectOption(tag)
    const result=await w.evaluate(async language=>{
      const c=document.createElement('canvas')
      c.width=800;c.height=160
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,800,160)
      ctx.fillStyle='black';ctx.font='56px sans-serif'
      ctx.fillText(language.startsWith('zh')?'网络通信':'FOLIA READER',50,100)
      return window.folia.recognize({mode:'windows',language},c.toDataURL())
    },tag)
    assert.match(result,tag.startsWith('zh')?/网络通信/:/READER/i)
    console.log('Windows OCR',tag,result)
  }
  // 单独模拟没有中文包的响应，不更改 Windows 已安装的语言。
  await w.getByLabel('识别方式').selectOption('off')
  await app.evaluate(({ipcMain})=>{
    ipcMain.removeHandler('languages')
    ipcMain.handle('languages',()=>['en-US'])
  })
  await w.getByLabel('识别方式').selectOption('windows')
  await w.getByRole('alert').filter({hasText:'未安装中文 OCR'}).waitFor({timeout:10000})
  assert.deepEqual(await language.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['','en-US'])
  console.log('PASS simulated absence of a Chinese language pack')
}finally{await app.close()}
