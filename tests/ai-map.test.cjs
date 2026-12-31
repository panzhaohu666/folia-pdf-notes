const {test}=require('node:test')
const assert=require('node:assert/strict')
const {packChapters,parseChapters,mergeChapters}=require('../desktop/aiMap')
const chapter=(title,page,depth=0)=>({title,page,depth})
const point=(title,page)=>({title,page,children:[]})
const answer=(points=[point('编址',3)])=>({chapters:[{title:'地址',points}]})
const blocks=()=>packChapters(['封面','a','b','c'],[chapter('地址',2)])[0]

test('AI 导图按顶层目录分章，跳过空章、空白页与首章前内容，保留实际页码',()=>{
  const pages=['封面','  ',' a ','b','','c']
  const batches=packChapters(pages,[chapter('末章',5),chapter('空章',2),chapter('正文',3),chapter('子节',4,1)])
  assert.equal(batches.length,1)
  assert.deepEqual(batches[0].map(b=>[b.title,b.start,b.end,b.text]),[
    ['正文',3,4,'[第 3 页]\na\n[第 4 页]\nb'],['末章',5,6,'[第 6 页]\nc']
  ])
  assert.deepEqual(packChapters(['','  '],[]),[])
})
test('无目录或仅有子目录时按 10 页分组，末块标题保留起止页',()=>{
  const batches=packChapters(Array(21).fill('字'),[chapter('子节',2,1)])
  assert.deepEqual(batches.flat().map(b=>b.title),['第 1–10 页','第 11–20 页','第 21–21 页'])
  assert.equal(batches[0][1].text.startsWith('[第 11 页]'),true)
})
test('大章节和超长单页分批不漏字，不拆代理对，合并后每章至多五点且覆盖后段',()=>{
  const text='汉'.repeat(23989)+'🌊'+'海'.repeat(24000)
  const batches=packChapters([text,'结尾','下一章'],[chapter('长章',1),chapter('短章',3)])
  assert.ok(batches.length>=3)
  for(const batch of batches) {
    assert.ok(batch.reduce((n,b)=>n+b.text.length+b.title.length,0)<=24000)
    assert.ok(batch.every(b=>b.text.isWellFormed() && /^\[第 \d+ 页\]/.test(b.text)))
  }
  const parts=batches.flat()
  assert.equal(parts.map(b=>b.text.replace(/\n?\[第 \d+ 页\]\n/g,'')).join(''),text+'结尾下一章')
  const chunks=parts.map((b,i)=>({...b,points:Array.from({length:5},(_,j)=>point(i+'-'+j,b.start))}))
  const merged=mergeChapters(chunks)
  assert.deepEqual(merged.map(c=>[c.title,c.page,c.end,c.points.length]),[['长章',1,2,5],['短章',3,3,5]])
  assert.ok(merged[0].points.some(p=>p.title==='1-0'))
  assert.ok(!JSON.stringify(merged).includes('结尾'))
})
test('正文连同标题和页码恰好达到 24000 不拆，超一字拆分且页码按实际分块回退',()=>{
  const toc=[chapter('A',1)]
  const fit=packChapters(['甲'.repeat(23991)],toc)
  assert.equal(fit.flat().length,1)
  const over=packChapters(['甲'.repeat(23992)],toc)
  assert.equal(over.length,2)
  assert.equal(over[1][0].text,'[第 1 页]\n甲')
  const split=packChapters(['甲'.repeat(23991),'乙'],toc)
  assert.equal(split.length,2)
  assert.equal(parseChapters(JSON.stringify(answer([point('要点',1)])),split[1])[0].points[0].page,2)
})
test('AI 导图接受普通 JSON 与完整代码围栏，对缺失、非整数和越界页码逐点回退',()=>{
  const points=[{title:'网络',page:4,children:[{title:'连接'},{title:'路由',page:5}]},
    point('协议',1),point('数据',2.1),point('传输','3'),point('例外',3)]
  const json=JSON.stringify(answer(points))
  for (const raw of [json,'\x60\x60\x60json\n'+json+'\n\x60\x60\x60']) {
    const [result]=parseChapters(raw,blocks())
    assert.deepEqual(result.points.map(p=>p.page),[4,2,2,2,3])
    assert.deepEqual(result.points[0].children.map(p=>p.page),[2,2])
  }
})
test('AI 导图拒绝缺字段、章节数不匹配、空标题、超长标题、过多节点和第三层',()=>{
  const p=point('要点',2),sub={title:'子点',page:3}
  for(const item of [{},{chapters:[]},{chapters:[{points:[p]}]},{chapters:[{title:'节'}]},
    answer([]),answer([{}]),answer([point('  ',2)]),answer([point('字'.repeat(41),3)]),
    {chapters:[{title:'字'.repeat(41),points:[p]}]},answer(Array(6).fill(p)),
    answer([{...p,children:Array(3).fill(sub)}]),answer([{...p,children:[{...sub,children:[sub]}]}]),
    answer([{...p,children:[{page:3}]}])]) {
    assert.throws(()=>parseChapters(JSON.stringify(item),blocks()),/格式/)
  }
  assert.throws(()=>parseChapters('not JSON',blocks()),/格式/)
})
