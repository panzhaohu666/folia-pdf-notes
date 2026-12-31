// 只向本机假接口发送现场生成的测试书。系统确认框的选择由脚本控制。
import { _electron as electron } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import { mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync } from 'node:fs'
import { resolve,join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createHash,randomUUID } from 'node:crypto'
import { newBook } from '../desktop/model.js'
import assert from 'node:assert/strict'

mkdirSync('.test-data',{recursive:true})
const root=resolve(mkdtempSync('.test-data/ai-ui-'))
const pdf=await PDFDocument.create()
for(let i=1;i<=3;i++) pdf.addPage().drawText('Page sample '+i,{x:60,y:720})
writeFileSync(join(root,'study.pdf'),await pdf.save())
execFileSync('python',['tests/samples.py','--desktop',root],{windowsHide:true})
const epubId=createHash('sha256').update(readFileSync(join(root,'coast.epub'))).digest('hex')
const existing=newBook(epubId,'coast.epub')
const time=new Date().toISOString()
existing.bookmarks=[2]
existing.notes.push({id:'demo',kind:'note',color:'#FFCF52',page:1,anchor:[0,4],rects:[[0,0,0,0]],
  quote:'风与海岸',body:'仅在本机的测试笔记',createdAt:time,updatedAt:time})
mkdirSync(join(root,'notes'))
writeFileSync(join(root,'notes',epubId+'.pdfnotes.json'),JSON.stringify(existing))
const key=randomUUID(),calls=[],logs=[]
let mode='ok'
const server=createServer(async (req,res)=>{
  const chunks=[]
  for await(const part of req) chunks.push(part)
  const body=Buffer.concat(chunks).toString()
  const input=JSON.parse(JSON.parse(body).messages[1].content)
  assert.doesNotMatch(body,/仅在本机的测试笔记|coast\.epub|rotation\.pdf|bookmarks|base64/)
  calls.push({input,authenticated:req.headers.authorization==='Bearer '+key})
  if(mode==='stall') {res.write('{"choices":');return}
  if(mode==='error') {res.writeHead(401);res.end(key);return}
  const chapters=input.map(({title},i)=>({title,points:[{title:'主题'+i,page:i+1,children:[{title:'细节'+i,page:2}]}]}))
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({chapters})}}]}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port+'/v1/chat/completions'
let app,w
async function launch(){
  app=await electron.launch({args:['.'],env:{...process.env,PDFNOTES_DATA:root,FOLIA_DEV_URL:''}})
  w=await app.firstWindow()
  w.setDefaultTimeout(10000)
  w.on('console',m=>logs.push(m.text()))
  w.on('pageerror',err=>{throw err})
  app.on('console',m=>logs.push(m.text()))
  await app.evaluate(({dialog})=>{
    global.approve=false
    global.stopPrompts=[]
    dialog.showMessageBoxSync=(_win,options)=>{
      global.stopPrompts.push(options)
      return global.stopChoice??0
    }
    dialog.showMessageBox=async (_win,info)=>{
      global.confirmation=info.detail
      return {response:global.approve?1:0}
    }
  })
}
const choose=file=>app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},join(root,file))
const button=name=>w.getByRole('button',{name,exact:true})
async function showMap(){
  await w.getByTitle('思维导图').click()
  assert.equal(await button('批注导图').getAttribute('aria-pressed'),'true')
  await button('AI 导图').click()
}
const approve=()=>app.evaluate(()=>{global.approve=true})
try{
  await launch()
  await choose('rotation.pdf')
  await w.locator('.welcome button').click()
  await w.locator('canvas[data-rendered]').first().waitFor()
  await showMap()
  await button('生成 AI 导图').waitFor()
  assert.equal(await w.locator('.ai-tree button').count(),0)
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(920,680))
  await button('配置 AI 导图').click()
  const secret=w.getByLabel('AI API Key')
  await secret.waitFor()
  const model=w.getByLabel('AI 模型',{exact:true})
  assert.equal(await model.inputValue(),'deepseek-flash')
  assert.ok(await secret.evaluate(el=>el===document.activeElement))
  assert.equal(await w.getByLabel('AI 接口地址').count(),0)
  assert.equal(await w.getByLabel('模型名').count(),0)
  assert.ok(await secret.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('dialog').getBoundingClientRect().bottom))
  assert.equal(await secret.getAttribute('type'),'password')
  if(process.env.FOLIA_AI_PREVIEW) await w.locator('dialog.settings section').last().screenshot({path:join(root,'simple.png')})
  // 使用随机 Key，只检查主进程确认信息。预设地址不允许发出请求。
  await secret.fill(key)
  for(const name of ['deepseek-flash','deepseek-v4-pro']) {
    if(name!=='deepseek-flash') await model.selectOption(name)
    assert.ok((await secret.inputValue())===key)
    await button('完成配置').click()
    await button('生成 AI 导图').click()
    await w.getByText('已取消生成').waitFor()
    const info=await app.evaluate(()=>global.confirmation)
    assert.ok(info.includes('https://api.deepseek.com/chat/completions') && info.includes(name))
    assert.ok(!info.includes(key))
    await button('配置 AI 导图').click()
  }
  await model.selectOption('custom')
  assert.equal(await secret.inputValue(),'')
  await w.getByLabel('AI 接口地址').fill(url)
  await secret.fill(key)
  await w.getByLabel('AI 接口地址').fill(url+'/')
  assert.equal(await secret.inputValue(),'')
  await w.getByLabel('AI 接口地址').fill(url)
  await w.getByLabel('模型名').fill('local')
  await secret.fill(key)
  await w.getByTitle('关闭设置').click()
  await button('生成 AI 导图').click()
  await w.getByText('已取消生成').waitFor()
  const confirmation=await app.evaluate(()=>global.confirmation)
  assert.ok(confirmation.includes(url) && confirmation.includes('3 章') && confirmation.includes('字符'))
  assert.ok(confirmation.includes('文档正文会发送到该地址；批注、图片、书签和笔记不会发送'))
  assert.equal(calls.length,0)
  await approve()
  await button('生成 AI 导图').click()
  await w.getByText('AI 生成，请核对').waitFor()
  const stage=w.locator('.ai-tree')
  const rect=await stage.boundingBox()
  assert.ok(rect.width<=await w.evaluate(()=>innerWidth))
  assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth))
  assert.ok(await stage.locator('.ai-chapter>.ai-node').first().evaluate(el=>
    getComputedStyle(el.querySelector('small')).color===getComputedStyle(el).color))
  if(process.env.FOLIA_AI_PREVIEW) await w.screenshot({path:join(root,'map.png')})
  assert.equal(calls.length,1)
  assert.ok(calls[0].authenticated)
  assert.deepEqual(calls[0].input.map(b=>b.title),['Chapter 1','Chapter 2','Chapter 3'])
  await w.locator('.ai-tree button').filter({hasText:'主题1'}).click()
  await w.waitForFunction(()=>document.querySelector('form input').value==='2')
  assert.equal(await w.locator('.mark').count(),0)
  await showMap()
  mode='error'
  await button('重新生成').click()
  await w.getByText(/HTTP 401/).waitFor()
  assert.ok(!await w.locator('body').innerText().then(s=>s.includes(key)))
  mode='stall'
  await button('重新生成').click()
  for(let i=0;i<100 && calls.length<3;i++) await new Promise(r=>setTimeout(r,50))
  assert.equal(calls.length,3)
  const prompts=()=>app.evaluate(()=>global.stopPrompts)
  for(const leave of [
    ()=>button('返回阅读').click(),
    ()=>button('批注导图').click(),
    ()=>w.keyboard.press('Escape'),
    ()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
  ]) {
    const before=(await prompts()).length
    await leave()
    for(let i=0;i<40 && (await prompts()).length===before;i++) await new Promise(r=>setTimeout(r,25))
    const shown=await prompts()
    assert.equal(shown.length,before+1)
    const prompt=shown.at(-1)
    assert.equal(prompt.buttons[prompt.defaultId],'继续生成')
    assert.equal(prompt.cancelId,prompt.defaultId)
    assert.match(prompt.detail,/无法续/)
    assert.ok(await button('取消生成').isVisible())
    assert.equal(calls.length,3)
  }
  await app.evaluate(()=>{global.stopChoice=1})
  await button('批注导图').click()
  await w.locator('.mind-map').getByText('还没有批注',{exact:true}).waitFor()
  await button('AI 导图').click()
  await w.getByText('AI 生成，请核对').waitFor()
  await button('重新生成').click()
  for(let i=0;i<100 && calls.length<4;i++) await new Promise(r=>setTimeout(r,50))
  assert.equal(calls.length,4)
  await button('取消生成').click()
  await w.getByText('已取消生成').waitFor()
  await w.getByText('AI 生成，请核对').waitFor()
  assert.ok(!await w.evaluate(key=>JSON.stringify(localStorage).includes(key),key))
  await button('重新生成').click()
  for(let i=0;i<100 && calls.length<5;i++) await new Promise(r=>setTimeout(r,50))
  assert.equal(calls.length,5)
  const closed=app.waitForEvent('close',{timeout:10000})
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
  await closed
  app=undefined
  await launch()
  await w.locator('canvas[data-rendered]').first().waitFor()
  await w.getByTitle('设置',{exact:true}).click()
  assert.equal(await w.getByLabel('AI API Key').inputValue(),'')
  assert.equal(await w.getByLabel('AI 模型',{exact:true}).inputValue(),'deepseek-flash')
  await w.getByTitle('关闭设置').click()
  await showMap()
  await w.getByText('AI 生成，请核对').waitFor()
  await button('删除导图').click()
  await button('确认删除').click()
  await button('生成 AI 导图').waitFor()
  assert.equal(readdirSync(join(root,'aimaps')).length,0)
  await button('返回阅读').click()
  await choose('coast.epub')
  await button('打开 PDF 或 EPUB').click()
  await w.locator('.epub-body h1').first().waitFor()
  await showMap()
  await button('配置 AI 导图').click()
  await w.getByLabel('AI 模型',{exact:true}).selectOption('custom')
  await w.getByLabel('AI 接口地址').fill(url)
  await w.getByLabel('模型名').fill('local')
  await w.getByLabel('AI API Key').fill(key)
  await w.getByTitle('关闭设置').click()
  mode='ok'
  await approve()
  await button('生成 AI 导图').click()
  await w.getByText('AI 生成，请核对').waitFor()
  const epub=calls.at(-1).input
  assert.equal(epub.length,1)
  assert.equal(epub[0].title,'第 1–2 页')
  assert.match(epub[0].text,/风与海岸[\s\S]*潮汐时刻表/)
  assert.doesNotMatch(epub[0].text,/海上日出|base64|cover.png/)
  await w.locator('.ai-tree button').filter({hasText:'细节0'}).click()
  await w.waitForFunction(()=>document.querySelector('form input').value==='2')
  const destination=join(root,'backup.json')
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file})},destination)
  await w.locator('.menu-wrap>button').click()
  await w.getByText('备份全部笔记',{exact:true}).click()
  await w.locator('.veil').waitFor({state:'hidden'})
  const backup=readFileSync(destination,'utf8')
  assert.doesNotMatch(backup,/主题0|细节0|aimaps/i)
  const saved=JSON.parse(backup).books.find(b=>b.id===epubId)
  assert.deepEqual(saved.notes,existing.notes)
  assert.deepEqual(saved.bookmarks,existing.bookmarks)
  for(const file of readdirSync(root,{recursive:true}).filter(s=>s.endsWith('.json'))) {
    const data=readFileSync(join(root,file),'utf8')
    assert.ok(!data.includes(key))
    if(file.endsWith('.pdfnotes.json')) {
      const book=JSON.parse(data)
      assert.deepEqual(book.notes,book.id===epubId?existing.notes:[])
    }
  }
  assert.ok(logs.every(s=>!s.includes(key)))
  console.log('PASS AI map / preset models / loopback only / consent / leave + close prompts / cancel / failure / reopen / delete / PDF + EPUB')
}finally{
  await app?.close()
  server.closeAllConnections()
  server.close()
}
