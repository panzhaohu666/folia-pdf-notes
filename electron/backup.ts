import type { Layouts, ShelfItem } from './model'

const validId = (id:string) => typeof id==='string' && /^[a-f0-9]{64}$/.test(id)
function invalid():never { throw Error('备份中的书库或导图布局无效，未导入') }

// 可选扩展保持 version 1。只保留可移植字段，不接受外部备份指定的路径。
export function metadata({shelf=[],layouts={}}:{shelf?:ShelfItem[]; layouts?:Layouts}) {
  if(!Array.isArray(shelf) || !layouts || typeof layouts!=='object' || Array.isArray(layouts)) invalid()
  const entries = shelf.map(item=>{
    if(!item) invalid()
    const {id,name,total,page,offset,count,opened}=item
    if(!validId(id) || typeof name!=='string' || /[\\/]/.test(name) ||
       !Number.isSafeInteger(total) || total<1 || !Number.isSafeInteger(page) || page<1 ||
       !Number.isFinite(offset) || offset<0 || offset>1 || !Number.isInteger(count) || count<0 ||
       !Number.isFinite(new Date(opened).getTime()) || !Number.isSafeInteger(opened)) invalid()
    return {id,name,total,page,offset,count,opened}
  })
  const clean:Layouts={}
  for(const [id,layout] of Object.entries(layouts)) {
    if(!validId(id) || !layout || typeof layout!=='object' || Array.isArray(layout)) invalid()
    clean[id]={}
    for(const [key,pos] of Object.entries(layout)) {
      if(!/^(root|[cp]\d+|n[\w-]{1,100})$/.test(key) || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) invalid()
      clean[id][key]={x:pos.x,y:pos.y}
    }
  }
  return {shelf:entries,layouts:clean}
}
