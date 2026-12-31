import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
const executablePath=process.env.FOLIA_TEST_EXE
const app=await electron.launch({args:executablePath?[]:['.'],executablePath,
  env:{...process.env,PDFNOTES_DATA:resolve(mkdtempSync('.test-data/css-')),FOLIA_DEV_URL:''}})
try{
  const w=await app.firstWindow()
  w.setDefaultTimeout(15000)
  const requests=[]
  w.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())})
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},
    resolve(process.env.FOLIA_FIXTURES||'.test-data','coast.epub'))
  await w.locator('.welcome button').click()
  const toggle=w.getByTitle('原书样式')
  const header=w.locator('.epub-body h1').first()
  await header.waitFor()
  assert.equal(await toggle.getAttribute('aria-pressed'),'false')
  const before=await header.evaluate(el=>getComputedStyle(el).color)
  await toggle.click()
  await w.waitForFunction(()=>document.querySelector('.epub-body h1')?.style.color==='rgb(153, 72, 48)')
  assert.notEqual(before,'rgb(153, 72, 48)')
  assert.deepEqual(await w.locator('.epub-body p').first().evaluate(el=>{
    const css=getComputedStyle(el)
    return [css.fontWeight,css.position,css.backgroundImage]
  }),['700','static','none'])
  assert.equal(await w.locator('.epub-body p').nth(3).evaluate(el=>el.style.fontStyle),'italic')
  assert.equal(await w.locator('.epub-body h2').first().evaluate(el=>el.style.color),'rgb(83, 118, 154)')
  await toggle.click()
  await w.waitForFunction(c=>getComputedStyle(document.querySelector('.epub-body h1')).color===c,before)
  assert.deepEqual(requests,[])
  console.log('PASS EPUB styles opt-in, internal CSS, inline, no external requests')
}finally{await app.close()}
