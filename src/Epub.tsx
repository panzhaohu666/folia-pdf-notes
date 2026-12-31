import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Archive from 'epubjs/src/archive'
import Packaging from 'epubjs/src/packaging'
import Navigation from 'epubjs/src/navigation'
import type { NavItem } from 'epubjs/types/navigation'
import { selectedParts, epubSegment } from './selection'
import { notesAt, type Note } from '../electron/model'
import type { Props } from './Reader'
import { plain, type Chapter, type Hit, type Location } from './pdf'
import { bookStyles } from './epubStyle'
import './epub.css'

type Anchor = [number, number]
export type EpubDocument = {
  kind: 'epub'
  chapters: Chapter[]
  hasToc: boolean
  pages: { pageNumber: number; path: string }[]
  cover?: string
  text(page: number): Promise<string>
  content(page: number, original:boolean): Promise<DocumentFragment>
  destroy(): void
}

// 解析相对路径只用于查询压缩包内的条目，任何资源都不通过浏览器导航或网络请求加载。
function localPath(href: string, base = '/') {
  if (!href || /^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(href.trim())) return ''
  const url = new URL(href, 'epub://archive' + base)
  return url.protocol === 'epub:' && url.host === 'archive' ? url.pathname : ''
}

const elements = new Set(('h1 h2 h3 h4 h5 h6 p span br hr b i del u s em strong sup sub small code pre div ' +
  'blockquote ol ul li dl dt dd ruby rt rp section figure figcaption table thead tbody tfoot tr td th caption').split(' '))
const skip = new Set('head script style title template noscript object iframe embed audio video canvas'.split(' '))

async function chapterFragment(raw:string,path:string,css?:(file:string)=>Promise<string>) {
  // template 的内容始终留在无浏览上下文的文档中。只复制正文白名单结构及文本，不复制脚本、属性或样式。
  const source = document.createElement('template')
  source.innerHTML = raw
  const sheets:string[]=[]
  if(css) for(const node of source.content.querySelectorAll('style,link[rel~="stylesheet"]')) {
    if(node.localName==='style') sheets.push(node.textContent??'')
    else {
      const file=localPath(node.getAttribute('href')??'',path)
      if(file) sheets.push(await css(file))
    }
  }
  const apply=css?bookStyles(source.content,sheets):undefined
  const output = document.createDocumentFragment()
  function copy(from: Node, to: Node) {
    if (from.nodeType === Node.TEXT_NODE) {
      to.appendChild(document.createTextNode(from.textContent || ''))
      return
    }
    if (!(from instanceof Element)) return
    const tag = from.localName
    if (skip.has(tag) || from.hasAttribute('hidden')) return
    if (tag === 'img' || tag === 'image') {
      const href = from.getAttribute('src') || from.getAttribute('href') || from.getAttribute('xlink:href') || ''
      const image = new Image()
      image.alt = from.getAttribute('alt') || ''
      image.dataset.path = localPath(href, path)
      to.appendChild(image)
      return
    }
    const parent = elements.has(tag) ? to.appendChild(document.createElement(tag)) : to
    if (parent!==to && parent instanceof HTMLElement) apply?.(from,parent)
    for (const child of from.childNodes) copy(child, parent)
  }
  for (const child of source.content.childNodes) copy(child, output)
  return output
}

async function thumbnail(blob: Blob) {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 180 / bitmap.width, 250 / bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.8)
  } finally { bitmap.close() }
}

export async function loadEpub(data: Uint8Array): Promise<EpubDocument> {
  const archive = new Archive()
  async function read(path: string) {
    const raw = path && await archive.getText(path)
    if (!raw) throw Error('EPUB 缺少内容文件 ' + path)
    return raw
  }
  async function xml(path: string) {
    const doc = new DOMParser().parseFromString(await read(path), 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('EPUB 的 XML 格式有误 ' + path)
    return doc
  }
  try {
    await archive.open(data)
    const container = await xml('/META-INF/container.xml')
    const opf = localPath(container.querySelector('rootfile')?.getAttribute('full-path') || '')
    const pack = new Packaging(await xml(opf))
    const pages = pack.spine.map(({idref}, i) => {
      const path = localPath(pack.manifest[idref]?.href, opf)
      if (!path) throw Error('该 EPUB 含有缺失或非本地的章节')
      return { pageNumber: i + 1, path }
    })
    if (!pages.length) throw Error('EPUB 未提供可阅读的章节')

    const chapters: Chapter[] = []
    const nav = localPath(pack.navPath || pack.ncxPath, opf)
    function walk(items: NavItem[], depth = 0) {
      for (const item of items) {
        const path = localPath(item.href, nav)
        const page = pages.find(p => p.path === path)?.pageNumber
        if (page && item.label.trim()) chapters.push({ page, depth, title: item.label.trim() })
        if (item.subitems) walk(item.subitems, depth + (page ? 1 : 0))
      }
    }
    if (nav) {
      try { walk(new Navigation(await xml(nav)).toc) }
      catch (error) { console.warn('EPUB 目录不可用', error) }
    }
    const hasToc=chapters.some(c=>c.depth===0)
    if (!chapters.length) {
      for (const {pageNumber:page} of pages) chapters.push({ page, title:'第 ' + page + ' 节', depth:0 })
    }
    const types = new Map(Object.values(pack.manifest).map(m => [localPath(m.href, opf),m.type]))
    function imageFile(path: string) {
      const type = types.get(path) || ''
      if (path && /^image\/(jpeg|png|gif|webp|avif|bmp)$/i.test(type)) return archive.getBlob(path, type)
    }
    let cover: string | undefined
    if (pack.coverPath) {
      try {
        const blob = await imageFile(localPath(pack.coverPath, opf))
        if (blob) cover = await thumbnail(blob)
      } catch (error) { console.warn('EPUB 封面不可用', error) }
    }
    const styles=new Map<string,Promise<string>>()
    function css(file:string) {
      if(types.get(file)!=='text/css') return Promise.resolve('')
      if(!styles.has(file)) styles.set(file,read(file).catch(()=>''))
      return styles.get(file)!
    }
    async function fragment(page:number,original=false) {
      const path = pages[page - 1].path
      return chapterFragment(await read(path), path, original?css:undefined)
    }
    return {
      kind:'epub', pages, chapters, hasToc, cover,
      async text(page) { return (await fragment(page)).textContent || '' },
      async content(page,original) {
        const root = await fragment(page,original)
        for (const image of root.querySelectorAll('img')) {
          try {
            const blob = await imageFile(image.dataset.path!)
            if (!blob) { image.remove(); continue }
            const url = URL.createObjectURL(blob)
            try {
              image.src = url
              await image.decode()
            } finally { URL.revokeObjectURL(url) }
          } catch (error) {
            image.remove()
            console.warn('EPUB 图片不可用', error)
          }
        }
        if (!root.textContent?.trim() && !root.querySelector('img')) throw Error('本节没有可显示的本地文字或图片')
        return root
      },
      destroy() { archive.destroy() }
    }
  } catch (error) {
    archive.destroy()
    throw error
  }
}

// EPUB 的搜索索引会移除空白字符，标注则始终锚定本章节原文中的 UTF-16 偏移量。
function searchAnchor(text: string, hit: Hit): Anchor | undefined {
  let from = -1, pos = 0
  for (let i = 0; i < text.length; i++) {
    const width = plain(text[i]).length
    if (!width) continue
    if (pos === hit.index) from = i
    pos += width
    if (from >= 0 && pos === hit.index + hit.query.length) return [from, i+1]
  }
}

type Mark = { left: number; top: number; width: number; height: number; note?: Note }
function project(body: HTMLElement, notes: Note[], target: Location) {
  const origin = body.getBoundingClientRect()
  const nodes: {node: Node; offset: number}[] = []
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let length = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, offset:length })
    length += node.textContent!.length
  }
  const marks: Mark[] = []
  function measure([from,to]: Anchor, note?: Note) {
    const index = marks.length
    const range = new Range()
    for (const {node,offset} of nodes) {
      if (offset >= to) break
      const count = node.textContent!.length
      if (offset + count <= from || !count) continue
      range.setStart(node, Math.max(0,from-offset))
      range.setEnd(node, Math.min(count,to-offset))
      for (const r of range.getClientRects()) {
        if (r.width < 0.5 || r.height < 1) continue
        if (!note && !target.hit) return r.top-origin.top
        marks.push({ left:r.left-origin.left, top:r.top-origin.top, width:r.width, height:r.height, note })
      }
    }
    return marks[index]?.top
  }
  for (const note of notes) if (note.anchor) measure(note.anchor, note)
  const anchor = target.hit ? searchAnchor(body.textContent || '', target.hit) : target.anchor
  const top = anchor && measure(anchor)
  return { marks, top }
}

type ReaderProps = Omit<Props,'doc'> & { doc: EpubDocument; original:boolean; go?(to:Location):void }
export function EpubReader(props:ReaderProps) {
  // 从目标章节开始，滚到下一节时追加正文。已加载的文字留在同一选择范围内。
  return <Flow key={props.target.page} {...props}/>
}

function Flow({doc,original,target,notes,zoom,active,go,onZoom,onPosition,onPick,onSelect}:ReaderProps) {
  const scroller=useRef<HTMLDivElement>(null)
  const [end,setEnd]=useState(Math.min(doc.pages.length,target.page+1))
  const [loaded,setLoaded]=useState(0)
  const [marks,setMarks]=useState<Mark[]>([])
  const located=useRef<Location>(undefined)
  const position=useRef({page:target.page,offset:target.offset??0})
  const sheets=()=>[...scroller.current!.querySelectorAll<HTMLElement>('.epub-sheet')]
  function current() {
    const el=scroller.current!
    const top=el.getBoundingClientRect().top+32
    const sheet=sheets().findLast(s=>s.getBoundingClientRect().top<=top) ?? sheets()[0]
    if (!sheet) return
    const page=Number(sheet.dataset.page)
    const max=page===doc.pages.length ? sheet.offsetHeight-el.clientHeight+40 : sheet.offsetHeight+18
    const offset=Math.min(1,Math.max(0,(top-12-sheet.getBoundingClientRect().top)/Math.max(1,max)))
    position.current={page,offset}
    onPosition(page,offset)
    if (el.scrollHeight-el.scrollTop-el.clientHeight<el.clientHeight && end<doc.pages.length) setEnd(end+1)
  }
  useEffect(()=>{
    const el=scroller.current!
    function wheel(e:WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      onZoom(zoom+(e.deltaY>0?-.1:.1))
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[zoom,onZoom])
  useLayoutEffect(()=>{
    const el=scroller.current!
    const rows=sheets()
    function layout() {
      const all:Mark[]=[]
      const dest=located.current===target ? position.current : target
      for(const sheet of rows) {
        const page=Number(sheet.dataset.page)
        const body=sheet.querySelector<HTMLElement>('.epub-body')!
        const base=body.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop
        const result=project(body,notesAt(notes,page),page===target.page?target:{page})
        for (const m of result.marks) all.push({...m,top:m.top+base,left:m.left+body.getBoundingClientRect().left-el.getBoundingClientRect().left})
        if(page===dest.page && sheet.dataset.ready) {
          const max=page===doc.pages.length ? sheet.offsetHeight-el.clientHeight+40 : sheet.offsetHeight+18
          const y=sheet.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop-20
          el.scrollTop=located.current!==target && result.top!==undefined ? base+result.top-95 :
            y+Math.max(0,max)*(dest.offset??0)
          located.current=target
        }
      }
      setMarks(all)
      if(located.current===target) current()
    }
    layout()
    const observer=new ResizeObserver(layout)
    for(const sheet of rows) observer.observe(sheet)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[loaded,notes,zoom,target,end])
  return <div ref={scroller} className="epub-reader scroller" onMouseDown={()=>onSelect()}
    onScroll={current} onMouseUp={()=>{
      const result=selectedParts(scroller.current!,'.epub-body',epubSegment)
      if(result) onSelect(result)
    }}>
    {doc.pages.slice(target.page-1,end).map(({pageNumber})=>
      <ChapterBody key={pageNumber} doc={doc} original={original} page={pageNumber} zoom={zoom} go={go}
        ready={()=>setLoaded(n=>n+1)}/>)}
    {marks.map(({note,...style},i)=>note ?
      <div key={i} data-note={note.id} className={`mark ${note.kind} ${note.id===active?'active':''}`}
        style={{...style,color:note.color}} title={note.body||note.quote} onClick={()=>onPick(note.id)}/> :
      <div key={i} className="match" style={style}/>)}
  </div>
}

function ChapterBody({doc,original,page,zoom,go,ready}:Pick<ReaderProps,'doc'|'original'|'zoom'|'go'> & {page:number; ready():void}) {
  const body=useRef<HTMLDivElement>(null)
  const [status,setStatus]=useState('载入章节…')
  useEffect(()=>{
    let stopped=false
    setStatus('载入章节…')
    doc.content(page,original).then(fragment=>{
      if(!stopped){body.current!.replaceChildren(fragment);setStatus('')}
    }).catch(e=>{
      if(!stopped) setStatus('章节加载失败 · '+String(e))
    }).finally(()=>{if(!stopped) ready()})
    return ()=>{stopped=true}
  },[doc,page,original])
  const title=doc.chapters.findLast(c=>c.page<=page)?.title
  return <div className="epub-sheet" data-page={page} data-ready={status==='载入章节…'?undefined:'true'}>
    <div className="epub-head"><span>{title}</span><small>{page} / {doc.pages.length}</small></div>
    {status && <p className="hint">{status}</p>}
    <div className="epub-content">
      <div className="epub-body" ref={body} style={{fontSize:18*zoom}}/>
    </div>
    {go && <div className="epub-steps">
      <button disabled={page===1} onClick={()=>go({page:page-1})}><ChevronLeft/>上一章</button>
      <button disabled={page===doc.pages.length} onClick={()=>go({page:page+1})}>下一章<ChevronRight/></button>
    </div>}
  </div>
}
