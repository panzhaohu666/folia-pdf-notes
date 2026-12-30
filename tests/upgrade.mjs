import { _electron as electron } from 'playwright-core'
import { cpSync,mkdtempSync,readFileSync } from 'node:fs'
import { resolve,join } from 'node:path'
import assert from 'node:assert/strict'

const dir=resolve(mkdtempSync('.test-data/upgrade-ui-'))
const old=join(dir,'original'),copy=join(dir,'copy')
const source=resolve('.test-data/study.pdf')
async function run(profile,exe,test) {
  const app=await electron.launch({executablePath:exe,args:exe?[]:['.'],env:{...process.env,PDFNOTES_DATA:profile,FOLIA_DEV_URL:''}})
  try {
    const w=await app.firstWindow()
    w.setDefaultTimeout(20000)
    const choose=file=>app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file)
    const backup=async file=>{
      await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file})},file)
      await w.locator('.menu-wrap>button').click()
      await w.getByText('备份全部笔记',{exact:true}).click()
      await w.locator('.veil').waitFor({state:'hidden'})
      return JSON.parse(readFileSync(file,'utf8'))
    }
    return await test({w,app,choose,backup})
  }finally{await app.close()}
}
const legacy=await run(old,resolve(process.env.FOLIA_OLD_EXE),async({w,app,choose,backup})=>{
  assert.equal(await app.evaluate(({app})=>app.getVersion()),'0.3.0')
  await choose(source)
  await w.locator('.welcome button').click()
  const input=w.locator('form input')
  await input.fill('2')
  await input.press('Enter')
  const text=w.locator('[data-page="2"] .textLayer span').filter({hasText:'网络通信'}).first()
  await text.waitFor()
  await w.getByTitle('添加书签').click()
  await text.evaluate(el=>{
    const range=document.createRange()
    range.setStart(el.firstChild,0)
    range.setEnd(el.firstChild,5)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await w.locator('.selection').waitFor()
  await w.keyboard.press('h')
  await w.locator('.card').waitFor()
  await w.getByTitle('思维导图').click()
  const item=w.locator('.map-node[data-kind=note]')
  await item.hover()
  const b=await item.boundingBox()
  await w.mouse.down()
  await w.mouse.move(b.x+b.width/2+50,b.y+b.height/2+60,{steps:6})
  await w.mouse.up()
  await w.getByTitle('关闭思维导图').click()
  return backup(join(dir,'legacy.json'))
})
const [book]=legacy.books,key='folia.map.'+book.id
assert.equal(book.page,2)
assert.deepEqual(book.bookmarks,[2])
assert.equal(book.notes.length,1)
cpSync(old,copy,{recursive:true})
const file=join(dir,'full.json')
const exe=process.env.FOLIA_TEST_EXE
const data=await run(copy,exe,async({w,backup})=>{
  await w.locator('.card').waitFor()
  await w.getByTitle('移除当前页书签').waitFor()
  assert.equal(await w.locator('form input').inputValue(),'2')
  const data=await backup(file)
  assert.deepEqual(data.books[0].notes,book.notes)
  assert.equal(data.books[0].page,book.page)
  assert.ok(Math.abs(data.books[0].offset-book.offset)<.01)
  assert.equal(data.shelf[0].id,book.id)
  assert.equal(data.shelf[0].name,'study.pdf')
  assert.ok(!JSON.stringify(data).includes('.test-data'))
  assert.ok(data.layouts[book.id]['n'+book.notes[0].id].x>0)
  return data
})
await run(join(dir,'import'),exe,async({w,choose})=>{
  for(const path of [join(dir,'legacy.json'),file]){
    await choose(path)
    await w.locator('.menu-wrap>button').click()
    await w.getByText('导入 JSON 备份',{exact:true}).click()
    await w.locator('.veil').waitFor({state:'hidden'})
    await w.getByText(/已合并 1 份/).waitFor()
  }
  assert.deepEqual(await w.evaluate(k=>JSON.parse(localStorage.getItem(k)),key),data.layouts[book.id])
  await w.getByTitle('书库',{exact:true}).click()
  await w.locator('.shelf-item').waitFor()
  assert.equal(await w.locator('.shelf-item').count(),1)
  await w.getByTitle('关闭书库').click()
  await choose(source)
  await w.locator('.welcome button').click()
  await w.locator('.card').waitFor()
  await w.getByTitle('移除当前页书签').waitFor()
})
console.log('PASS 0.3.0 profile copy / old JSON / shelf, reading position, bookmarks, notes and map layout',dir)
