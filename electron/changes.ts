import type { Book } from './model'

const stamp=(previous?:string)=>new Date(Math.max(Date.now(),previous?Date.parse(previous)+1:0)).toISOString()
const optional=(deleted:Map<string,string>,marks:Map<string,{at:string;deleted:boolean}>)=>({
  ...(deleted.size?{deletedNotes:Object.fromEntries(deleted)}:{}),
  ...(marks.size?{bookmarkChanges:Object.fromEntries(marks)}:{})
})

// 所有编辑与撤销都经过此处。只记录实际移除过的编号，不从缺席推断删除。
export function editMarks(book:Book,patch:Partial<Pick<Book,'notes'|'bookmarks'>>):Book {
  const deleted=new Map(Object.entries(book.deletedNotes??{}))
  const marks=new Map(Object.entries(book.bookmarkChanges??{}))
  const next={...book,...patch}
  if(patch.notes) {
    const before=new Map(book.notes.map(n=>[n.id,n]))
    const after=new Set(patch.notes.map(n=>n.id))
    for(const n of book.notes) if(!after.has(n.id)) deleted.set(n.id,stamp(n.updatedAt))
    next.notes=patch.notes.map(n=>{
      const old=before.get(n.id)
      if(old===n || (!old&&!deleted.has(n.id))) return n
      const updatedAt=stamp(deleted.get(n.id)??old?.updatedAt)
      deleted.delete(n.id)
      return {...n,updatedAt}
    })
  }
  if(patch.bookmarks) {
    const before=new Set(book.bookmarks),after=new Set(patch.bookmarks)
    for(const p of new Set([...before,...after])) if(before.has(p)!==after.has(p)) {
      marks.set(String(p),{at:stamp(marks.get(String(p))?.at),deleted:!after.has(p)})
    }
  }
  delete next.deletedNotes
  return {...next,...optional(deleted,marks)}
}

export function mergeMarks(a:Book,b:Book,sync:boolean) {
  const notes=new Map(a.notes.map(n=>[n.id,n]))
  const deleted=new Map(Object.entries(a.deletedNotes??{}))
  for(const n of b.notes) {
    const old=notes.get(n.id)
    if(!old||Date.parse(n.updatedAt)>Date.parse(old.updatedAt)) notes.set(n.id,n)
  }
  for(const [id,at] of Object.entries(b.deletedNotes??{})) {
    if(!deleted.has(id)||Date.parse(at)>Date.parse(deleted.get(id)!)) deleted.set(id,at)
  }
  for(const [id,at] of deleted) {
    const n=notes.get(id)
    if(!n) continue
    if(Date.parse(at)>=Date.parse(n.updatedAt)){
      if(sync){notes.delete(id);continue}
      // 手动导入备份可显式恢复删除的内容。
      notes.set(id,{...n,updatedAt:stamp(at)})
    }
    deleted.delete(id)
  }
  const pages=new Set([...a.bookmarks,...b.bookmarks])
  const marks=new Map(Object.entries(a.bookmarkChanges??{}))
  for(const [p,v] of Object.entries(b.bookmarkChanges??{})){
    const prev=marks.get(p)
    if(!prev||Date.parse(v.at)>Date.parse(prev.at)||(Date.parse(v.at)===Date.parse(prev.at)&&v.deleted)) marks.set(p,v)
  }
  for(const [p,v] of marks) if(v.deleted&&pages.has(+p)){
    if(sync) pages.delete(+p)
    else marks.set(p,{deleted:false,at:stamp(v.at)})
  }
  return {notes:[...notes.values()],bookmarks:[...pages],deletedNotes:undefined,...optional(deleted,marks)}
}
