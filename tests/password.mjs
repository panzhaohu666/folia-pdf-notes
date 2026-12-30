// 本地集成测试。用已安装的 Python pypdf 在隔离目录中现场生成样例。
import { _electron as electron } from 'playwright-core'
import { mkdirSync,mkdtempSync,readFileSync,readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve,join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
mkdirSync('.test-data',{recursive:true})
const root=resolve(mkdtempSync('.test-data/password-'))
const secret=randomUUID()
const result=spawnSync('python',['-c',`
import sys, pypdf, secrets
for mode in ('user','owner'):
    doc=pypdf.PdfWriter()
    doc.add_blank_page(width=400,height=600)
    doc.encrypt(sys.stdin.readline().strip() if mode=='user' else '', secrets.token_hex(24))
    doc.write(mode+'.pdf')
`],{cwd:root,input:secret+'\n',windowsHide:true})
if (result.status) throw Error('请配置 Python 和 pypdf 后重试')
const executablePath=process.env.FOLIA_TEST_EXE
const launch=()=>electron.launch({executablePath,args:executablePath?[]:['.'],env:{...process.env,PDFNOTES_DATA:root,FOLIA_DEV_URL:''}})
let app=await launch()
try {
  let w=await app.firstWindow()
  w.setDefaultTimeout(12000)
  const open=async (name,p=w)=>{
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},join(root,name+'.pdf'))
    await p.getByTitle(/打开 PDF/).click()
  }
  const ready=p=>p.locator('canvas[data-rendered]').first().waitFor()
  await open('owner')
  await ready(w)
  assert.equal(await w.locator('.password').count(),0)
  await open('user')
  await w.locator('.password').getByText('取消').click()
  await w.locator('.veil').waitFor({state:'hidden'})
  assert.match(await w.locator('.filename').innerText(),/owner/)
  await w.getByTitle('双文档并排').click()
  const right=w.locator('[data-slot="1"]')
  await open('user',right)
  const enter=async value=>{
    const field=w.getByLabel('文档密码')
    await field.fill(value)
    await field.press('Enter')
  }
  await enter('wrong')
  await w.getByText(/密码错误/).waitFor()
  await enter(secret)
  await ready(right)
  await right.getByTitle('添加书签').click()
  await w.keyboard.press('Control+z')
  await right.getByTitle('添加书签').waitFor()
  await right.getByTitle('关闭右侧文档').click()
  await right.waitFor({state:'detached'})
  await w.getByTitle('书库').click()
  await w.locator('.shelf-item').filter({hasText:'user'}).click()
  await enter(secret)
  await ready(w)
  await w.getByTitle('添加书签').click()
  for(const [ext,label] of [['md','Markdown 笔记'],['json','备份全部笔记']]){
    const out=join(root,'test.'+ext)
    await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:path})},out)
    await w.locator('.menu-wrap>button').click()
    await w.getByText(label,{exact:true}).click()
    await w.locator('.veil').waitFor({state:'hidden'})
    assert.ok(!readFileSync(out,'utf8').includes(secret))
  }
  await app.close()
  app=await launch()
  w=await app.firstWindow()
  await enter(secret)
  await ready(w)
  await w.getByTitle('移除当前页书签').waitFor()
  for (const f of ['shelf.json','settings.json',...readdirSync(join(root,'notes')).map(n=>'notes/'+n)])
    assert.ok(!readFileSync(join(root,f),'utf8').includes(secret))
  console.log('PASS owner-only, cancel, wrong, retry, side by side, undo, shelf, export, restart')
} finally {await app.close()}
