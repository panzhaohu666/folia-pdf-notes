const {test}=require('node:test')
const assert=require('node:assert/strict')
const {newBook,validate,notesAt,exportNotes,colors}=require('../desktop/model')
const {exportOutline}=require('../desktop/outline')

test('多页与跨节按单条导出及定位，首段字段兼容旧版本',()=>{
  for(const ext of ['pdf','epub']){
    const b=newBook('c'.repeat(64),'sample.'+ext)
    const parts=[3,4,5].map(page=>({page,rects:[[1,2,3,4]],anchor:ext==='epub'?[0,4]:undefined}))
    const date=new Date().toISOString()
    const n={id:'abc',kind:'highlight',color:colors[0],quote:'选中内容',body:'说明',...parts[0],
      segments:parts,createdAt:date,updatedAt:date}
    b.notes=[n]
    validate(b)
    assert.equal(notesAt(b.notes,4)[0].id,n.id)
    assert.equal(notesAt(b.notes,5)[0].page,5)
    assert.equal(notesAt(b.notes,6).length,0)
    for(const raw of [exportNotes(b,'md'),exportNotes(b,'tsv'),exportOutline(b,[],'html'),exportOutline(b,[],'opml')]){
      assert.match(raw,/3-5/)
      assert.equal(raw.split('选中内容').length,2)
    }
    const old={...n}
    delete old.segments
    validate({...b,notes:[old]})
    parts[2].page=2
    assert.throws(()=>validate(b),/格式/)
  }
})
