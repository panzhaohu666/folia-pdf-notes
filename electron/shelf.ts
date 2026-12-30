import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { atomicWrite } from './library'
import { type Book, type ShelfItem } from './model'

type Entry = Omit<ShelfItem, 'name'|'missing'|'cover'> & { path:string; name?:string }
const validId = (id:string) => /^[a-f0-9]{64}$/.test(id)

// 书库索引和封面只留在本机。整库导出不包含文件路径。
export class Shelf {
  private entries = new Map<string,Entry>()
  private file: string
  constructor(private root:string) {
    this.file = join(root,'shelf.json')
    if (!existsSync(this.file)) return
    try {
      const entries: Entry[] = JSON.parse(readFileSync(this.file,'utf8'))
      for (const item of entries) {
        if (item && validId(item.id) && typeof item.path === 'string' && !/^[\\/]{2}/.test(item.path) &&
          Number.isSafeInteger(item.total) && item.total > 0) this.entries.set(item.id,item)
      }
    } catch (error) {
      console.warn('无法加载书库索引，保留原件并在重新打开文档时重建', error)
      atomicWrite(this.file + '.damaged-' + Date.now(),readFileSync(this.file,'utf8'))
    }
  }
  private persist() { atomicWrite(this.file,JSON.stringify([...this.entries.values()])) }
  path(id:string) {
    const path = this.entries.get(id)?.path
    if (!path) throw Error('此文档已不在书库中')
    return path
  }
  register(book:Book, path:string, total:number, cover?:string) {
    if (!validId(book.id)) throw Error('无效的文档编号')
    if (cover && cover.length < 500_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(cover)) {
      atomicWrite(join(this.root, book.id+'.cover'),cover)
    }
    this.entries.set(book.id,{ id:book.id,path,total,opened:Date.now(),page:book.page,
      offset:book.offset,count:book.notes.length })
    this.persist()
  }
  track(book:Book) {
    const e = this.entries.get(book.id)
    if (!e || (e.page === book.page && e.offset === book.offset && e.count === book.notes.length)) return
    this.entries.set(book.id,{...e,page:book.page,offset:book.offset,count:book.notes.length})
    this.persist()
  }
  restore(items:ShelfItem[]) {
    for(const {id,name,total,page,offset,count,opened} of items) {
      if (!this.entries.has(id)) this.entries.set(id,{id,name,total,page,offset,count,opened,path:''})
    }
    if (items.length) this.persist()
  }
  list():ShelfItem[] {
    return [...this.entries.values()].sort((a,b)=>b.opened-a.opened).map(({path,...item})=>{
      const file = join(this.root,item.id+'.cover')
      const cover = existsSync(file) ? readFileSync(file,'utf8') : undefined
      return {...item,name:basename(path)||item.name||'未关联文档',missing:!path||!existsSync(path),cover}
    })
  }
}
