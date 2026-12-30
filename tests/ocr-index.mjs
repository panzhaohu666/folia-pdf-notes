import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync,readdirSync } from 'node:fs'
import { resolve,join } from 'node:path'
const dir=resolve(mkdtempSync('.test-data/scan-ui-'))
const executablePath=process.env.FOLIA_TEST_EXE
for(const fresh of [true,false]){
 const app=await electron.launch({args:executablePath?[]:['.'],executablePath,
   env:{...process.env,PDFNOTES_DATA:dir,FOLIA_DEV_URL:''}})
 try{
   const w=await app.firstWindow()
   w.setDefaultTimeout(20000)
   if(fresh){
     await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},resolve('.test-data/scan.pdf'))
     await w.locator('.welcome button').click()
     await w.getByTitle('设置',{exact:true}).click()
     await w.getByLabel('识别方式').selectOption('windows')
     await w.getByLabel('识别语言').selectOption('zh-Hans-CN')
     await w.getByTitle('关闭设置').click()
   }
   await w.locator('.paper canvas[data-rendered]').first().waitFor()
   await w.keyboard.press('Control+f')
   if(fresh){
     await w.getByText('建立离线索引',{exact:true}).click()
     await w.getByText(/已索引 2 页/).waitFor()
   }
   await w.locator('#search').fill('网络')
   await w.locator('.result').filter({hasText:'第 2 页'}).first().click()
   await w.waitForFunction(()=>document.querySelector('form input').value==='2')
   assert.ok(readdirSync(join(dir,'ocr')).length)
   if(!fresh){
     await w.getByText('清除索引',{exact:true}).click()
     await w.getByText('0 处匹配',{exact:true}).waitFor()
     assert.equal(readdirSync(join(dir,'ocr')).length,0)
   }
 }finally{await app.close()}
}
console.log('PASS Windows OCR / scanned pages / cache search after restart / clear')
