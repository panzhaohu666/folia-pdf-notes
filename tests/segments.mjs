import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { resolve,join } from 'node:path'
const env=process.env
const executablePath=env.FOLIA_TEST_EXE
mkdirSync('.test-data',{recursive:true})
const root=resolve(mkdtempSync('.test-data/cross-'))
const app=await electron.launch({args:executablePath?[]:['.'],executablePath,env:{...env,PDFNOTES_DATA:root,FOLIA_DEV_URL:''}})
try{
 const w=await app.firstWindow()
 w.setDefaultTimeout(20000)
 const errors=[]
 w.on('pageerror',e=>errors.push(e.message))
 for(const epub of [false,true]){
  const file=epub ? env.FOLIA_TEST_EPUB : env.FOLIA_TEST_PDF
  if(!file)throw Error('请设置 FOLIA_TEST_PDF 和 FOLIA_TEST_EPUB')
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},resolve(file))
  await w.getByTitle(/打开 PDF/).click()
  const first=epub?1:Number(env.FOLIA_TEST_PAGE||1),last=first+(epub?1:2)
  const scope=epub?'.epub-sheet':'.paper'
  const page=n=>w.locator(scope+'[data-page="'+n+'"]')
  if (!epub){
    await w.locator('form input').fill(String(first))
    await w.locator('form input').press('Enter')
  }
  const part=epub?'.epub-body p':'.textLayer span'
  for(let p=first;p<=last;p++)await page(p).locator(part).first().waitFor()
  await w.evaluate(({first,last,scope,part})=>{
    function text(n,end){
      const els=[...document.querySelectorAll(scope+'[data-page="'+n+'"] '+part)]
      return (end?els:els.reverse()).find(e=>e.firstChild?.nodeType===3&&e.firstChild.data.trim().length>=4).firstChild
    }
    const a=text(first,false),b=text(last,true)
    const sel=window.getSelection()
    sel.setBaseAndExtent(b,4,a,0)
    b.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  },{first,last,scope,part})
  await w.locator('.selection').waitFor()
  await w.keyboard.press('h')
  const coords=async()=>page(first).evaluate(e=>{
    const mark=e.querySelector('.mark') || document.querySelector('.epub-reader .mark')
    const r=mark.getBoundingClientRect(),b=e.getBoundingClientRect()
    return [(r.left-b.left)/b.width,(r.top-b.top)/b.height,r.width/b.width]
  })
  await w.locator('.mark.highlight').first().waitFor()
  await w.locator('.card').waitFor()
  assert.equal(await w.locator('.card').count(),1)
  const before=await coords()
  await w.getByTitle('放大').click()
  if(epub){
    await w.waitForFunction(()=>[...document.querySelectorAll('.epub-body')].every(root=>{
      const a=root.getBoundingClientRect()
      return [...document.querySelectorAll('.epub-reader .mark')].some(e=>{
        const b=e.getBoundingClientRect()
        return b.top>=a.top-1 && b.bottom<=a.bottom+1
      })
    }))
  } else {
    for(let p=first;p<=last;p++)await page(p).locator('.mark').first().waitFor()
    const after=await coords()
    assert.ok(after.every((n,i)=>Math.abs(n-before[i])<.001))
  }
  await w.locator('.card-tools [title="天蓝"]').click()
  const ids=await w.locator('.mark').evaluateAll(els=>els.map(e=>e.dataset.note))
  assert.equal(new Set(ids).size,1)
  await w.keyboard.press('Delete')
  await w.locator('.mark').first().waitFor({state:'detached'})
  await w.keyboard.press('Control+z')
  await w.locator('.card').waitFor()
  await w.locator('.note-body').click()
  await w.locator('.save').getByText('已保存',{exact:true}).or(w.getByText('已保存',{exact:true})).first().waitFor()
  const dir=join(root,'notes')
  const b=readdirSync(dir).filter(f=>f.endsWith('.pdfnotes.json')).map(f=>JSON.parse(readFileSync(join(dir,f),'utf8'))).find(b=>b.name.endsWith(epub?'epub':'pdf'))
  assert.equal(b.notes.length,1)
  assert.equal(b.notes[0].segments.length,last-first+1)
  assert.equal(b.notes[0].color,'#79B6FF')
  console.log('PASS selection, zoom, color, delete, undo, jump',epub?'EPUB':'PDF',first,last)
 }
 assert.deepEqual(errors,[])
}finally{await app.close()}
