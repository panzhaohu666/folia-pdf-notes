const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const fs = require('node:fs')
const { Library } = require('../desktop/library')
const { newBook, validate, colors } = require('../desktop/model')
const { syncWebDav, apiOcr } = require('../desktop/services')

async function local(t,handle) {
  const server = createServer(async (req,res)=>{
    const chunks = []
    for await (const part of req) chunks.push(part)
    handle(req,res,Buffer.concat(chunks).toString('utf8'))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  return 'http://127.0.0.1:'+server.address().port+'/notes/'
}
function library() {
  fs.mkdirSync('.test-data',{recursive:true})
  return new Library(fs.mkdtempSync('.test-data/sync-'))
}
const id = 'd'.repeat(64)
function pen() {
  const time = new Date().toISOString()
  return {id:'p1',kind:'ink',color:colors[2],page:1,quote:'手写',body:'重点',rects:[[10,20,35,80]],
    createdAt:time,updatedAt:time,ink:{points:[[10,20],[35,80]],width:3,rotation:0}}
}
test('手写坐标、角度和宽度校验',()=>{
  const b = newBook(id,'读书笔记.pdf')
  b.notes.push(pen())
  assert.equal(validate(b),b)
  for (const change of [{width:0},{rotation:17},{points:[]},{points:[[1,NaN]]},{points:[[2]]}]) {
    b.notes[0].ink = {...pen().ink,...change}
    assert.throws(()=>validate(b),/格式/)
  }
})
test('WebDAV 两个独立笔记库首传、双向合并与重复同步，不上传密码或文档路径',async t=>{
  let data
  const calls = []
  const url = await local(t,(req,res,body)=>{
    calls.push([req.method,req.url,req.headers['if-match'] || req.headers['if-none-match'],!!req.headers.authorization])
    if (req.method === 'GET') {
      if (!data) res.writeHead(404)
      else res.writeHead(200,{etag:'"rev1"'})
      res.end(data)
    } else { data=body; res.writeHead(201); res.end() }
  })
  const config = {url,username:'demo',password:'示例口令'}
  const a=library(), b=library(), first=newBook(id,'示例.pdf')
  first.notes.push(pen())
  first.page = 8
  first.offset = .35
  first.progressAt = '2026-10-15T10:00:00Z'
  a.save(first)
  await syncWebDav(a,config,new Map())
  assert.deepEqual(calls.slice(0,2),[
    ['GET','/notes/Folia-notes.json',undefined,true],['PUT','/notes/Folia-notes.json','*',true]
  ])
  assert.doesNotMatch(data,/示例口令|http:|\.test-data/)
  b.save({...newBook(id,'示例.pdf'),bookmarks:[1],progressAt:'2026-10-14T10:00:00Z'})
  b.save(newBook('f'.repeat(64),'读物.epub'))
  await syncWebDav(b,config,new Map())
  assert.equal(b.load(id,'').book.notes[0].ink.width,3)
  assert.equal(b.load(id,'').book.page,8)
  assert.equal(b.load(id,'').book.offset,.35)
  assert.equal(JSON.parse(data).books.find(book=>book.id===id).page,8)
  assert.deepEqual(calls[3],['PUT','/notes/Folia-notes.json','"rev1"',true])
  await syncWebDav(a,config,new Map())
  await syncWebDav(a,config,new Map())
  assert.deepEqual(a.load(id,'').book.bookmarks,[1])
  assert.equal(JSON.parse(a.backup()).books.length,2)
  assert.equal(a.load(id,'').book.notes.length,1)
})
test('损坏备份、条件写入冲突及重定向均不改本地库',async t=>{
  let mode='broken', writes=0
  const url=await local(t,(req,res)=>{
    if(req.method==='PUT'){writes++;res.writeHead(412);res.end();return}
    if(mode==='redirect'){res.writeHead(302,{location:'/other'});res.end();return}
    res.writeHead(200,{etag:'"r"'})
    res.end(mode==='broken' ? 'not json' : JSON.stringify({version:1,books:[newBook(id,'示例.pdf')]}))
  })
  const lib=library(), before=lib.backup()
  const sync=()=>syncWebDav(lib,{url,username:'',password:''},new Map())
  await assert.rejects(sync)
  assert.equal(writes,0)
  mode='conflict'
  await assert.rejects(sync,/冲突|已变化/)
  mode='redirect'
  await assert.rejects(sync,/302/)
  assert.equal(writes,1)
  assert.equal(lib.backup(),before)
})
test('可选 OCR 只发送选区，解析多行结果，拒绝明文外部地址及关闭状态',async t=>{
  let requests=0, payload
  const url=await local(t,(req,res,body)=>{
    requests++
    payload={key:req.headers.apikey,body}
    res.end(JSON.stringify({ParsedResults:[{ParsedText:'第一行'},{ParsedText:'第二行'}]}))
  })
  const config={mode:'api',key:'test-only',url}
  const image='data:image/png;base64,iVBORw0KGgo='
  assert.equal(await apiOcr(config,image),'第一行\n第二行')
  assert.equal(payload.key,'test-only')
  assert.ok(payload.body.includes(image))
  assert.ok(!payload.body.includes('test-only'))
  await assert.rejects(apiOcr({...config,mode:'off'},image))
  await assert.rejects(apiOcr({...config,url:'http://example.invalid/ocr'},image),/HTTPS/)
  assert.equal(requests,1)
})

test('WebDAV 只读自检、删除传播与撤销恢复，未同步的书签及笔记不受影响',async t=>{
  const {editMarks}=require('../desktop/changes')
  const {checkWebDav}=require('../desktop/services')
  let body,calls=0
  const url=await local(t,(req,res,data)=>{
    calls++
    if(req.method==='PROPFIND') {
      assert.equal(req.url,'/notes/')
      assert.equal(req.headers.depth,'0')
      res.writeHead(207)
    }else if(req.method==='PUT') {body=data;res.writeHead(204)}
    else {res.writeHead(body?200:404,{etag:'"a"'});res.end(body);return}
    res.end()
  })
  const a=library(),b=library(),cfg={url,username:'',password:''}
  await checkWebDav(cfg)
  assert.equal(calls,1)
  assert.equal(body,undefined)
  const sync=lib=>syncWebDav(lib,cfg,new Map())
  const original={...newBook(id,'旧书.pdf'),notes:[pen()],bookmarks:[1]}
  a.save(original)
  await sync(a)
  b.save({...original,notes:[...original.notes,{...pen(),id:'other'}],bookmarks:[1,3]})
  const deleted=editMarks(original,{notes:[],bookmarks:[]})
  a.save(deleted)
  await sync(a)
  await sync(b)
  await sync(a)
  for(const lib of [a,b]){
    const saved=lib.load(id,'').book
    assert.deepEqual(saved.notes.map(n=>n.id),['other'])
    assert.deepEqual(saved.bookmarks,[3])
  }
  const restored=editMarks(deleted,{notes:original.notes,bookmarks:[1]})
  a.save(restored)
  await sync(a)
  await sync(b)
  assert.deepEqual(b.load(id,'').book.bookmarks.sort(),[1,3])
  assert.equal(b.load(id,'').book.notes.length,2)
  b.save(deleted)
  b.restore(JSON.stringify({version:1,books:[original]}))
  assert.equal(b.load(id,'').book.notes.length,1)
  assert.deepEqual(b.load(id,'').book.bookmarks,[1])
})
test('同步冲突包含文件名及服务器的修改时间，停止同步',async t=>{
  const url=await local(t,(req,res)=>{
    res.writeHead(req.method==='GET'?404:412,{'last-modified':'Thu, 01 Jan 2026 12:00:00 GMT'})
    res.end()
  })
  await assert.rejects(syncWebDav(library(),{url,username:'',password:''},new Map()),/Folia-notes.json.*冲突.*2026.*重新同步/)
})
