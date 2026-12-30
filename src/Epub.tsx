import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Archive from 'epubjs/src/archive'
import Packaging from 'epubjs/src/packaging'
import Navigation from 'epubjs/src/navigation'
import type { NavItem } from 'epubjs/types/navigation'
import type { Note } from '../electron/model'
import type { Props } from './Reader'
import { plain, type Chapter, type Hit, type Location } from './pdf'
import './epub.css'

type Anchor = [number, number]
export type EpubDocument = {
  kind: 'epub'
  chapters: Chapter[]
  pages: { pageNumber: number; path: string }[]
  cover?: string
  text(page: number): Promise<string>
  content(page: number): Promise<DocumentFragment>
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

function chapterFragment(raw: string, path: string) {
  // template 的内容始终留在无浏览上下文的文档中。只复制正文白名单结构及文本，不复制脚本、属性或样式。
  const source = document.createElement('template')
  source.innerHTML = raw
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
    async function fragment(page: number) {
      const path = pages[page - 1].path
      return chapterFragment(await read(path), path)
    }
    return {
      kind:'epub', pages, chapters, cover,
      async text(page) { return (await fragment(page)).textContent || '' },
      async content(page) {
        const root = await fragment(page)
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

function scrollFraction(el:HTMLElement) {
  const height = el.scrollHeight - el.clientHeight
  // Windows 分数缩放下 scrollTop 可为小数，另外两个高度是整数。
  return height > 0 ? Math.min(1,Math.max(0,el.scrollTop / height)) : 0
}

type ReaderProps = Omit<Props,'doc'> & { doc: EpubDocument; go?(to:Location):void }
export function EpubReader(props: ReaderProps) {
  return <EpubChapter key={props.target.page} {...props} />
}

function EpubChapter({doc, target, notes, zoom, active, go, onZoom, onPosition, onPick, onSelect}: ReaderProps) {
  const page = target.page
  const scroller = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const offset = useRef(target.offset ?? 0)
  const located = useRef<Location>(undefined)
  const [ready,setReady] = useState(false)
  const [error,setError] = useState('')
  const [marks,setMarks] = useState<Mark[]>([])
  const title = doc.chapters.findLast(c => c.page <= page)?.title

  useEffect(() => {
    let disposed = false
    // 先同步当前章节，即使损坏的章节加载失败，工具栏仍可跳过它。
    onPosition(page,offset.current)
    doc.content(page).then(fragment => {
      if (disposed) return
      body.current!.replaceChildren(fragment)
      setReady(true)
    }).catch(error => {
      if (!disposed) setError('章节加载失败 · ' + (error instanceof Error ? error.message : String(error)))
    })
    return () => { disposed = true }
  }, [doc,page])

  useLayoutEffect(() => {
    if (!ready) return
    const el = scroller.current!
    function layout() {
      const {marks,top} = project(body.current!, notes.filter(n => n.page === page), target)
      setMarks(marks)
      const height = el.scrollHeight - el.clientHeight
      if (located.current !== target) {
        located.current = target
        const delta = body.current!.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
        el.scrollTop = top === undefined ? height * (target.offset ?? 0) : Math.max(0, delta + top - 95)
        offset.current = scrollFraction(el)
        onPosition(page, offset.current)
      } else el.scrollTop = height * offset.current
    }
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(body.current!)
    observer.observe(el)
    return () => observer.disconnect()
  }, [notes,page,target,ready,zoom])

  useEffect(() => {
    const el = scroller.current!
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      onZoom(zoom + (e.deltaY > 0 ? -0.1 : 0.1))
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return () => el.removeEventListener('wheel',wheel)
  }, [zoom,onZoom])

  function selection() {
    const sel = window.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return
    const range = sel.getRangeAt(0)
    const root = body.current!
    if (!root.contains(range.commonAncestorContainer)) return
    const before = document.createRange()
    before.selectNodeContents(root)
    before.setEnd(range.startContainer, range.startOffset)
    const raw = range.toString(), quote = raw.trim()
    const rect = range.getClientRects()[0]
    if (!quote || !rect) return
    const from = before.toString().length + raw.indexOf(quote), to = from + quote.length
    onSelect({ page, anchor:[from,to], rects:[[from,0,to,0]], quote, x:rect.left+rect.width/2, y:rect.top })
  }

  return <div ref={scroller} className="epub-reader scroller" data-page={page} onMouseDown={() => onSelect()}
    onScroll={e => {
      if (!ready) return
      const el = e.currentTarget
      offset.current = scrollFraction(el)
      onPosition(page,offset.current)
    }}>
    <div className="epub-sheet">
      <div className="epub-head"><span>{title}</span><small>{page} / {doc.pages.length}</small></div>
      {!ready && <p className="hint">{error || '载入章节…'}</p>}
      <div className="epub-content">
        <div className="epub-body" ref={body} style={{fontSize:18*zoom}} onMouseUp={selection} />
        {marks.map(({note,...style},i) => note
          ? <div key={i} data-note={note.id} className={`mark ${note.kind} ${note.id===active?'active':''}`}
              style={{...style,color:note.color}} title={note.body||note.quote} onClick={() => onPick(note.id)}/>
          : <div key={i} className="match" style={style}/>)}
      </div>
      {go && <div className="epub-steps">
        <button disabled={page===1} onClick={() => go({page:page-1})}><ChevronLeft/>上一章</button>
        <button disabled={page===doc.pages.length} onClick={() => go({page:page+1})}>下一章<ChevronRight/></button>
      </div>}
    </div>
  </div>
}
