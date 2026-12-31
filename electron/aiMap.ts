import type { Chapter } from './outline'

export interface AiConfig { url:string; model:string; key:string }
export interface AiProfile { url:string; model:string; custom:boolean }
export interface AiSettings extends AiProfile { key:string; useSavedKey?:boolean }
export const defaultAi:AiSettings={custom:false,url:'https://api.deepseek.com/chat/completions',model:'deepseek-flash',key:''}

export function aiConfigured(config:AiSettings) {
  return !!(config.url.trim() && config.model.trim() && (config.key.trim() || config.useSavedKey))
}
export interface AiNode { title:string; page:number }
export interface AiPoint extends AiNode { children:AiNode[] }
export interface AiChapter extends AiNode { end:number; points:AiPoint[] }
export interface Block { section:number; title:string; start:number; end:number; text:string }
type Part = Pick<Block,'section'|'title'|'start'|'end'> & {points:AiPoint[]}

const budget=24000
const rangeTitle=(start:number,end:number)=>'第 '+start+'–'+end+' 页'

// 页码从 1 开始。优先在页间切分，单页超限时给每段重新加上页码。
export function packChapters(pages:string[],chapters:Chapter[]):Block[][] {
  const sections=chapters.filter(c=>c.depth===0 && Number.isSafeInteger(c.page) && c.page>=1 && c.page<=pages.length)
    .sort((a,b)=>a.page-b.page)
  if(!sections.length) {
    for(let page=1;page<=pages.length;page+=10) {
      sections.push({page,depth:0,title:rangeTitle(page,Math.min(page+9,pages.length))})
    }
  }
  const batches:Block[][]=[]
  let batch:Block[]=[],used=0
  function add(block:Block) {
    const size=block.title.length+block.text.length
    if(used+size>budget || batch.length===8) {batch=[];used=0}
    if(!batch.length) batches.push(batch)
    batch.push(block)
    used+=size
  }
  for(const [i,c] of sections.entries()) {
    const end=(sections[i+1]?.page??pages.length+1)-1
    const title=Array.from(c.title.trim()).slice(0,40).join('') || rangeTitle(c.page,end)
    const limit=budget-title.length
    let start=c.page,text='',last=start
    for(let page=c.page;page<=end;page++) {
      let rest=pages[page-1].trim()
      const label='[第 '+page+' 页]\n'
      while(rest) {
        if(text && text.length+1+label.length+rest.length>limit) {
          add({section:c.page,title,start,end:last,text})
          text=''
          start=page
        }
        const prefix=(text?'\n':'')+label
        let count=limit-text.length-prefix.length
        if(count<rest.length && /[\uD800-\uDBFF]/.test(rest[count-1])) count--
        text+=prefix+rest.slice(0,count)
        rest=rest.slice(count)
        last=page
      }
    }
    if(text) add({section:c.page,title,start,end,text})
  }
  return batches
}

function invalid():never { throw Error('AI 导图格式无效') }
function record(value:unknown,keys:string[]):Record<string,unknown> {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
     Object.keys(value).some(key=>!keys.includes(key))) invalid()
  return value as Record<string,unknown>
}
function title(value:unknown) {
  if(typeof value!=='string' || !value.trim() || Array.from(value).length>40) invalid()
  return value.trim()
}
function points(value:unknown,start:number,end:number):AiPoint[] {
  if(!Array.isArray(value) || !value.length || value.length>5) invalid()
  function node(raw:Record<string,unknown>) {
    const p=raw.page
    const page=typeof p==='number' && Number.isSafeInteger(p) && p>=start && p<=end ? p : start
    return {title:title(raw.title),page}
  }
  return value.map(item=>{
    const point=record(item,['title','page','children'])
    const children=point.children===undefined ? [] : point.children
    if(!Array.isArray(children) || children.length>2) invalid()
    return {...node(point),children:children.map(child=>node(record(child,['title','page'])))}
  })
}

// 只取通过检查的纯文本和页码。目录标题及章节范围由文档决定。
export function parseChapters(raw:string,batch:Block[]):Part[] {
  const text=raw.trim()
  const fence=/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(text)
  let data:unknown
  try { data=JSON.parse(fence?.[1]??text) } catch { invalid() }
  const list=record(data,['chapters']).chapters
  if(!Array.isArray(list) || list.length!==batch.length) invalid()
  return list.map((item,i)=>{
    const c=record(item,['title','points'])
    title(c.title)
    const {section,title:heading,start,end}=batch[i]
    return {section,title:heading,start,end,points:points(c.points,start,end)}
  })
}

// 同章分段轮流取点，超过五段时均匀选取首尾和中间段。
export function mergeChapters(parts:Part[]):AiChapter[] {
  const result:AiChapter[]=[]
  for(let i=0;i<parts.length;) {
    const first=parts[i]
    let j=i+1
    while(parts[j]?.section===first.section) j++
    const group=parts.slice(i,j)
    const selected=group.length<=5 ? group : Array.from({length:5},(_,k)=>group[Math.round(k*(group.length-1)/4)])
    const items:AiPoint[]=[]
    for(let rank=0;rank<5 && items.length<5;rank++) {
      for(const part of selected) if(part.points[rank] && items.length<5) items.push(part.points[rank])
    }
    result.push({title:first.title,page:first.section,end:parts[j-1].end,points:items})
    i=j
  }
  return result
}

export function readChapters(data:unknown,total:number):AiChapter[] {
  if(!Array.isArray(data) || !data.length || data.length>total) invalid()
  let last=0
  return data.map(item=>{
    const c=record(item,['title','page','end','points'])
    const {page,end}=c
    if(typeof page!=='number'||typeof end!=='number'||!Number.isSafeInteger(page)||!Number.isSafeInteger(end)||
      page<=last||end<page||end>total) invalid()
    last=end
    return {title:title(c.title),page,end,points:points(c.points,page,end)}
  })
}
