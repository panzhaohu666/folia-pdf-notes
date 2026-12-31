import { _electron as electron } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { readFileSync,writeFileSync,mkdtempSync,existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve,join } from 'node:path'
const executablePath=process.env.FOLIA_TEST_EXE
const root=resolve(mkdtempSync('.test-data/output-'))
const fixtures=resolve(process.env.FOLIA_FIXTURES||'.test-data')
const app=await electron.launch({args:executablePath?[]:['.'],executablePath,env:{...process.env,PDFNOTES_DATA:root,FOLIA_DEV_URL:''}})
try{
 const w=await app.firstWindow()
 w.setDefaultTimeout(20000)
 const open=async file=>{
   await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file)
   await w.getByTitle(/打开 PDF/).click()
   await w.locator('.veil').waitFor({state:'hidden'})
 }
 const menu=()=>w.locator('.menu-wrap>button').click()
 const button=w.getByText('带批注的 PDF',{exact:true})
 const emit=async (file,response)=>{
   await app.evaluate(({dialog},args)=>{
     global.checkPdf={}
     dialog.showSaveDialog=async (_,options)=>{
       global.checkPdf.path=options.defaultPath
       return {canceled:false,filePath:args.file}
     }
     dialog.showMessageBox=async(_,options)=>{
       global.checkPdf.warning=options.message
       return {response:args.response}
     }
   },{file,response})
   await menu()
   await button.click()
   await w.locator('.veil').waitFor({state:'hidden'})
   return app.evaluate(()=>global.checkPdf)
 }
 for(const name of ['rotation','form']){
   const file=join(fixtures,name+'.pdf')
   const source=readFileSync(file)
   const id=createHash('sha256').update(source).digest('hex')
   const doc=await PDFDocument.load(source)
   const stamp='2026-01-01T00:00:00Z'
   const notes=['highlight','underline','wave','strike','note','ink','box'].map((kind,i)=>{
     const page=i%3+1,y=705-i*46
     const note={id:'x'+i,page,kind,quote:'标记',body:i===4?'**说明** 中文原文':'',rects:[[100,y,220,y-20]],color:'#FF8E91',createdAt:stamp,updatedAt:stamp}
     if(i===3 || i===5)note.body='检查预览文字与图标的间距'
     if(i===5)note.ink={points:[[104,y],[130,y-17],[220,y]],width:3}
     if(!i)note.segments=[{page,rects:note.rects},{page:2,rects:note.rects},{page:3,rects:note.rects}]
     if(i===6)note.image='data:image/png;base64,'+readFileSync(join(fixtures,'cover.png')).toString('base64')
     return note
   })
   await open(file)
   await w.locator('.paper canvas[data-rendered]').first().waitFor()
   await menu()
   assert.equal(await button.isDisabled(),true)
   await menu()
   const backup=join(root,'notes.json')
   writeFileSync(backup,JSON.stringify({version:1,books:[{version:1,id,name:name+'.pdf',page:1,offset:0,zoom:1,bookmarks:[],notes}]}))
   await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},backup)
   await menu()
   await w.getByText('导入 JSON 备份',{exact:true}).click()
   await w.locator('.card').nth(6).waitFor()
   const out=join(root,name+'-批注.pdf')
   if(name==='form'){
     const info=await emit(out,0)
     assert.match(info.warning,/签名/)
     assert.ok(!existsSync(out))
   }else{
     await emit(file,1)
     await w.getByText(/不能覆盖/).waitFor()
   }
   const result=await emit(out,1)
   if(!existsSync(out))console.log(await w.locator('.toast').allTextContents())
   assert.equal(result.path,name+'-批注.pdf')
   assert.ok(readFileSync(file).equals(source))
   const data=readFileSync(out)
   const pdf=await PDFDocument.load(data)
   assert.equal(pdf.getPageCount(),3)
   assert.deepEqual(pdf.getPages().map(p=>p.getCropBox()),doc.getPages().map(p=>p.getCropBox()))
   assert.deepEqual(pdf.getPages().map(p=>p.getRotation()),doc.getPages().map(p=>p.getRotation()))
   const js=await import('pdfjs-dist/legacy/build/pdf.mjs')
   const task=js.getDocument({data:new Uint8Array(data),cMapPacked:true,
     standardFontDataUrl:resolve('public/pdfjs/standard_fonts')+'/',cMapUrl:resolve('public/pdfjs/cmaps')+'/'})
   const check=await task.promise
   assert.equal((await check.getOutline()).length,3)
   assert.ok((await (await check.getPage(1)).getAnnotations()).some(a=>a.subtype==='Link'))
   assert.ok((await (await check.getPage(2)).getAnnotations()).some(a=>a.contentsObj?.str.includes('中文原文')))
   if(name==='form')assert.ok((await check.getFieldObjects()).has('Test'))
   for(let i=1;i<=3;i++) {
     const page=await check.getPage(i)
     const view=page.getViewport({scale:1})
     // Edge 在文本注释位置绘制图标。验证它位于预览右侧的空白区，含旋转和裁切页。
     const note=notes.find(n=>n.page===i&&n.body)
     const horizontal=([x,y,u,v])=>[view.convertToViewportPoint(x,y)[0],view.convertToViewportPoint(u,v)[0]]
     const [a,b]=horizontal(note.rects[0])
     const left=Math.min(Math.max(5,Math.min(a,b)),view.width-245)
     const icon=(await page.getAnnotations()).find(n=>n.subtype==='Text'&&n.contentsObj?.str===note.body)
     assert.ok(icon)
     const [x1,x2]=horizontal(icon.rect)
     assert.ok(Math.min(x1,x2)>=left+204 && Math.max(x1,x2)<=left+240,
       '第 '+i+' 页原生注释图标必须位于预览文字右侧')
     const {createCanvas}=await import('@napi-rs/canvas')
     const canvas=createCanvas(Math.ceil(view.width),Math.ceil(view.height))
     await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport:view}).promise
     const [x,y]=view.convertToViewportPoint(160,695)
     const [r,g]=canvas.getContext('2d').getImageData(Math.round(x),Math.round(y),1,1).data
     assert.ok(r-g>15,'第 '+i+' 页投影未对齐')
   }
   await task.destroy()
   await open(out)
   await w.locator('.paper canvas[data-rendered]').first().waitFor()
   assert.equal(await w.locator('.card').count(),0)
   console.log('PASS',name,'PDF.js render, geometry, links, comments, form, original intact',out)
 }
}finally{await app.close()}
