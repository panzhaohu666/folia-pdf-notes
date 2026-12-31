const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {createServer}=require('node:http')
const {AiMaps}=require('../desktop/aiService')
const {Library}=require('../desktop/library')
const {newBook}=require('../desktop/model')
const id='a'.repeat(64)
const content=(title='传输层')=>({chapters:[{title:'一',points:[{title,page:2}]}]})
const chat=(data=content())=>JSON.stringify({choices:[{message:{content:JSON.stringify(data)}}]})

async function fixture(t) {
  const requests=[]
  const server=createServer(async (req,res)=>{
    const chunks=[]
    for await(const buf of req) chunks.push(buf)
    requests.push({url:req.url,auth:req.headers.authorization,body:Buffer.concat(chunks).toString()})
    reply(res,requests.length)
  })
  let reply=res=>res.end(chat())
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  fs.mkdirSync('.test-data',{recursive:true})
  const root=fs.mkdtempSync('.test-data/ai-')
  const config={url:'http://127.0.0.1:'+server.address().port+'/v1/chat/completions',key:randomUUID(),model:'local-test'}
  const service=new AiMaps(root,fetch)
  const run=(consent=async()=>true,pages=['标题','正文'],progress)=>service.generate(id,pages.length,pages,[],config,consent,progress)
  return {root,service,run,requests,config,respond:fn=>{reply=fn}}
}
test('确认前不请求，取消、全扫描和不安全地址不发送，拒绝非法指纹',async t=>{
  const f=await fixture(t)
  assert.equal(await f.run(async summary=>{
    assert.equal(summary.url,f.config.url)
    assert.equal(summary.chapters,1)
    assert.equal(summary.characters,4)
    assert.ok(!JSON.stringify(summary).includes(f.config.key))
    return false
  }),null)
  await assert.rejects(f.run(undefined,['',' ']),/文字/)
  for(const url of ['http://example.invalid/chat/completions','https://example.invalid/v1','http://localhost/chat/completions?token=x','file:///chat/completions']){
    f.config.url=url
    await assert.rejects(f.run(),/地址|HTTPS/)
  }
  assert.throws(()=>f.service.load('../',1))
  assert.deepEqual(f.requests,[])
})
test('假接口仅收到模型和正文，成功后独立保存、重读和删除，不进入笔记和备份',async t=>{
  const {service,config,requests,run,root}=await fixture(t)
  const library=new Library(path.join(root,'notes'))
  const book={...newBook(id,'私有文件名.pdf'),bookmarks:[1]}
  library.save(book)
  const backup=library.backup()
  const progress=[]
  const result=await run(undefined,undefined,(n,total)=>progress.push([n,total]))
  assert.equal(requests.length,1)
  assert.equal(requests[0].url,'/v1/chat/completions')
  assert.equal(requests[0].auth,'Bearer '+config.key)
  const data=JSON.parse(requests[0].body)
  assert.equal(data.model,'local-test')
  const document=JSON.parse(data.messages[1].content)
  assert.deepEqual(document,[{title:'第 1–2 页',text:'[第 1 页]\n标题\n[第 2 页]\n正文'}])
  assert.ok(!requests[0].body.includes(config.key))
  assert.equal(result[0].points[0].page,2)
  assert.deepEqual(progress.at(-1),[1,1])
  assert.deepEqual(new AiMaps(root,fetch).load(id,2),result)
  const file=fs.readFileSync(path.join(root,'aimaps',id+'.json'),'utf8')
  assert.ok(!file.includes(config.key) && !file.includes('正文'))
  assert.equal(service.load('b'.repeat(64),2),null)
  assert.throws(()=>service.load(id,1),/格式/)
  service.delete(id)
  assert.equal(service.load(id,2),null)
  assert.equal(library.backup(),backup)
})
test('非法 JSON 或响应结构只重试一次，服务回显 Key 时不写入导图或错误',async t=>{
  const f=await fixture(t)
  f.respond((res,n)=>res.end(n===1?'invalid':chat()))
  const original=await f.run()
  assert.equal(f.requests.length,2)
  const malformed=JSON.stringify({choices:{0:{message:{content:JSON.stringify(content())}}}})
  for(const body of ['not JSON',malformed,chat({chapters:[]}),chat(content(f.config.key))]){
    const before=f.requests.length
    f.respond(res=>res.end(body))
    await assert.rejects(f.run(),e=>/格式/.test(e.message)&&!e.message.includes(f.config.key))
    assert.equal(f.requests.length,before+2)
    assert.deepEqual(f.service.load(id,2),original)
  }
})
test('非 200 和重定向不重放，不披露错误正文，多批中途失败保留旧图',async t=>{
  const f=await fixture(t)
  const original=await f.run()
  f.respond((res,n)=>{
    if(n===2) return res.end(chat(content('新结果')))
    res.writeHead(n===3?403:307,{location:'/other'})
    res.end(f.config.key)
  })
  await assert.rejects(f.run(undefined,['章'.repeat(30000),'尾']),e=>/403/.test(e.message)&&!e.message.includes(f.config.key))
  await assert.rejects(f.run(),/307/)
  assert.equal(f.requests.length,4)
  assert.deepEqual(f.service.load(id,2),original)
})
test('本地短 Key 与协议字段重名时不误拒绝，标题回显仍拒绝',async t=>{
  const f=await fixture(t)
  f.config.key='page'
  const result=await f.run()
  assert.equal(result[0].points[0].title,'传输层')
  f.respond(res=>res.end(chat(content('泄漏 page'))))
  await assert.rejects(f.run(),/格式/)
  assert.deepEqual(f.service.load(id,2),result)
})
test('等待响应时取消或读取超时均保留旧图，后续可再生成',async t=>{
  const f=await fixture(t)
  const original=await f.run()
  const slow=new AiMaps(f.root,fetch,150)
  f.respond(res=>res.write('{"choices":'))
  await assert.rejects(slow.generate(id,2,['a','b'],[],f.config,async()=>true),/超时/)
  let ready
  const received=new Promise(resolve=>{ready=resolve})
  f.respond(()=>ready())
  const pending=f.run()
  await received
  assert.ok(f.service.allows(f.config.url))
  f.service.cancel(id)
  assert.equal(await pending,null)
  assert.ok(!f.service.allows(f.config.url))
  assert.deepEqual(f.service.load(id,2),original)
  f.respond(res=>res.end(chat(content('替换成功'))))
  assert.equal((await f.run())[0].points[0].title,'替换成功')
})
