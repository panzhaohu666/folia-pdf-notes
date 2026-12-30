import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { EpubDocument } from './Epub'
import MarkdownIt from 'markdown-it'
import { ScanText, Bookmark, BookOpen, ChevronRight, FileText, ListTree, MessageSquareText, Search, X, Pencil, Trash2 } from 'lucide-react'
import { pageRange, colors, labels, ordered, type Book, type Color, type Note, type OcrIndex, type OcrConfig } from '../electron/model'
import { findHits, plain, type Chapter, type DocumentView, type Hit, type Location } from './pdf'

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false }).disable(['link', 'image', 'autolink'])
function Markdown({ body }: { body: string }) {
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: markdown.render(body) }} />
}
export function Palette({ color, choose }: { color: Color, choose(c: Color): void }) {
  return <div className="palette">{colors.map((c,i) => <button title={['金黄','薄荷绿','天蓝','薰衣草紫','珊瑚红'][i]}
    aria-pressed={color === c} key={c} style={{ background: c }} onClick={() => choose(c)} />)}</div>
}
export type Tab = 'toc' | 'bookmarks' | 'search'
interface NavigationProps {
  slot:number
  ocr:OcrConfig
  settings():void
  tab: Tab
  change(tab: Tab): void
  clearMatch(): void
  doc: DocumentView | EpubDocument
  book: Book
  go(to: Location): void
  bookmark(page: number): void
}
export function Navigation({tab, change, clearMatch, doc, book, go, bookmark, slot, ocr, settings}: NavigationProps) {
  const [query, setQuery] = useState('')
  function updateQuery(value: string) {
    clearMatch()
    setQuery(value)
  }
  const [hits, setHits] = useState<Hit[]>([])
  const [progress, setProgress] = useState(0)
  const [limit, setLimit] = useState(100)
  const [failed, setFailed] = useState(0)
  const [selected, setSelected] = useState<Hit>()
  const cache = useRef(new Map<number, string>())
  const [folded, setFolded] = useState(new Set<number>())
  const [index,setIndex]=useState<OcrIndex>({})
  const [scanning,setScanning]=useState(0)
  const [message,setMessage]=useState('')
  const stop=useRef(false)
  const indexed=Object.keys(index).length
  useEffect(()=>{
    if(doc.kind!=='pdf') return
    let active=true
    window.folia.ocrIndex(book.id).then(data=>{if(active)setIndex(data)})
      .catch(()=>setMessage('缓存无法读取，请清除索引后重试'))
    return ()=>{active=false;stop.current=true}
  },[book.id,doc])
  async function scan() {
    if(doc.kind!=='pdf'||ocr.mode!=='windows') return
    stop.current=false
    setMessage('')
    const result={...index}
    try {
      for(const page of doc.pages) {
        if(stop.current) break
        const p=page.pageNumber
        if(p in result) continue
        setScanning(p)
        const data=await page.getTextContent()
        if(data.items.some(i=>'str' in i&&i.str.trim())) continue
        const view=page.getViewport({scale:1})
        const viewport=page.getViewport({scale:Math.min(3,2200/Math.max(view.width,view.height))})
        const canvas=document.createElement('canvas')
        canvas.width=Math.ceil(viewport.width)
        canvas.height=Math.ceil(viewport.height)
        await page.render({canvas,viewport}).promise
        if(stop.current) break
        try {
          result[p]=await window.folia.recognize(ocr,canvas.toDataURL())
        } catch(e) {
          if(e instanceof Error && e.message.includes('未识别到文字')) result[p]=''
          else throw e
        } finally {canvas.width=canvas.height=0}
        if(stop.current) break
        await window.folia.ocrIndex(book.id,result)
      }
      setMessage(stop.current?'已停止，已完成的页面会保留':Object.keys(result).length?'':'没有需要识别的图片页')
    } catch(e) {setMessage(String(e).replace(/^.*Error:\s*/,''))}
    finally {
      try {setIndex(await window.folia.ocrIndex(book.id))}
      catch {setMessage('缓存无法读取，请清除索引后重试')}
      setScanning(0)
    }
  }
  async function clearIndex() {
    try {setIndex(await window.folia.ocrIndex(book.id,null));setMessage('')}
    catch {setMessage('清除失败，请检查本机文件权限')}
  }
  const current = doc.chapters.findLastIndex(c => c.page <= book.page)
  useEffect(() => {
    const term = plain(query)
    setLimit(100)
    setFailed(0)
    setProgress(0)
    setHits([])
    setSelected(undefined)
    if (!term) return
    let cancel = false
    const timer = setTimeout(async () => {
      const found: Hit[] = []
      for (let n = 1; n <= doc.pages.length; n++) {
        if (cancel) return
        let text = cache.current.get(n)
        if (text === undefined) {
          try {
            if (doc.kind === 'epub') text = plain(await doc.text(n))
            else {
              const data = await doc.pages[n-1].getTextContent()
              text = plain(data.items.map(i => 'str' in i ? i.str : '').join(''))
            }
            cache.current.set(n, text)
          } catch (e) {
            if (cancel) return
            console.warn('无法搜索页面', n, e)
            setFailed(v => v + 1)
          }
        }
        if (cancel) return
        if (text) found.push(...findHits(text, term, n))
        else if(index[n]) found.push(...findHits(plain(index[n]),term,n).map(h=>({...h,ocr:true})))
        if (n % 12 === 0 || n === doc.pages.length || n === 1) {
          setHits(found.slice())
          setProgress(n)
          await new Promise(r => setTimeout(r, 0))
        }
      }
    }, 260)
    return () => { cancel = true; clearTimeout(timer) }
  }, [query, doc, index])
  const jump = (hit: Hit) => { setSelected(hit); go({page:hit.page, hit:hit.ocr?undefined:hit}) }
  return <aside className="navigation">
    <div className="tabs">
      <button className={tab === 'toc' ? 'on' : ''} onClick={() => change('toc')}><BookOpen/>目录</button>
      <button className={tab === 'bookmarks' ? 'on' : ''} onClick={() => change('bookmarks')}><Bookmark/>书签</button>
      <button className={tab === 'search' ? 'on' : ''} onClick={() => change('search')}><Search/>搜索</button>
    </div>
    <div className="nav-list" key={tab}>
      {tab === 'toc' && (doc.chapters.length ? doc.chapters.map((c,i,list) => {
        for (let j = i - 1, depth = c.depth; j >= 0 && depth; j--) {
          if (list[j].depth >= depth) continue
          if (folded.has(j)) return null
          depth = list[j].depth
        }
        const parent = list[i+1]?.depth > c.depth
        return <div key={i} className={`row ${i === current ? 'current' : ''} ${!c.depth ? 'head' : ''}`}
          style={{paddingLeft: 6 + Math.min(5,c.depth) * 15}}>
          {parent ? <button title="展开或折叠" className={folded.has(i) ? '' : 'expanded'} onClick={() => {
            const set = new Set(folded)
            if (set.has(i)) set.delete(i)
            else set.add(i)
            setFolded(set)
          }}><ChevronRight/></button> : <span className="space"/>}
          <button title={c.title} className="entry" onClick={() => go({page:c.page})}><span>{c.title}</span><small>{c.page}</small></button>
        </div>
      }) : <p className="hint">此文档没有内置目录。<br/>可使用书签标记重要页面。</p>)}
      {tab === 'bookmarks' && (book.bookmarks.length ? book.bookmarks.map(page =>
        <div key={page} className={`row ${page === book.page ? 'current' : ''}`}>
          <button className="entry" onClick={() => go({page})}><Bookmark fill="currentColor"/>第 {page} 页</button>
          <button title="移除书签" onClick={() => bookmark(page)}><X/></button>
        </div>) : <p className="hint">点击工具栏的书签图标<br/>收藏当前页。</p>)}
      {tab === 'search' && <>
        <label className="search-box"><Search/><input id={slot ? "search-right" : "search"} autoFocus placeholder="在文档中搜索" value={query}
          onChange={e => updateQuery(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && hits.length) jump(hits[(hits.indexOf(selected!) + 1) % hits.length])
          }}/>{query && <button title="清除" onClick={() => updateQuery('')}><X/></button>}</label>
        {doc.kind==='pdf' && <div className="scan-index">
          <small>扫描件 · {scanning?'正在识别 '+scanning+' / '+doc.pages.length:'已索引 '+indexed+' 页'}</small>
          <div>{scanning?<button onClick={()=>{stop.current=true}}>停止识别</button>:
            ocr.mode==='windows'?<button onClick={scan}>{indexed?'继续索引':'建立离线索引'}</button>:
              <button onClick={settings}>配置离线 OCR</button>}
            {!scanning && !!(indexed||message) && <button onClick={clearIndex}>清除索引</button>}</div>
          {message && <small role="status">{message}</small>}
        </div>}
        {query && <p className="result-count">{hits.length} 处匹配 {progress < doc.pages.length && `· 已搜索 ${progress} 页`}
          {failed > 0 && ` · ${failed} 页读取失败`}</p>}
        {hits.slice(0,limit).map((h,i) => <button key={i} className={`result ${h === selected ? 'current' : ''}`}
          onClick={() => jump(h)}><small>第 {h.page} 页{h.ocr?' · OCR':''}</small>
          <span>{h.snippet.split(h.query).map((part,k) => <span key={k}>{!!k && <mark>{h.query}</mark>}{part}</span>)}</span>
        </button>)}
        {hits.length > limit && <button onClick={() => setLimit(limit + 100)}>显示更多</button>}
      </>}
    </div>
  </aside>
}

interface NoteProps {
  book: Book
  chapters: Chapter[]
  active?: string
  jump(n: Note): void
  edit(n: Note): void
  remove(id: string): void
  recolor(id: string, c: Color): void
}
export function Notes({book,chapters,active,jump,edit,remove,recolor}: NoteProps) {
  const list = useRef<HTMLDivElement>(null)
  const [outline, setOutline] = useState(false)
  const [byChapter, setByChapter] = useState(false)
  const groups = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const n of ordered(book.notes)) {
      const chapter = chapters.findLast(c => c.page <= n.page && c.depth === 0)
      const title = outline && byChapter && chapter ? chapter.title : `第 ${n.page} 页`
      if (!map.has(title)) map.set(title, [])
      map.get(title)!.push(n)
    }
    return [...map.entries()]
  }, [book.notes, byChapter, outline, chapters])
  useEffect(() => {
    const card = list.current?.querySelector('.selected')
    if (card) {
      const parent = card.closest('details')
      if (parent) parent.open = true
      card.scrollIntoView({ block: 'nearest' })
    }
  }, [active, outline])
  return <aside className="notes">
    <div className="tabs">
      <button className={!outline ? 'on' : ''} onClick={() => setOutline(false)}><MessageSquareText/>批注 <b>{book.notes.length}</b></button>
      <button className={outline ? 'on' : ''} onClick={() => setOutline(true)}><ListTree/>大纲</button>
    </div>
    {outline && <div className="grouping">分组方式
      <select value={byChapter ? 'chapter' : 'page'} onChange={e => setByChapter(e.target.value === 'chapter')}>
        <option value="page">按页码</option><option value="chapter" disabled={!chapters.length}>按章节</option>
      </select>
    </div>}
    <div className="note-list" ref={list}>
      {!groups.length && <div className="hint"><FileText size={30}/><strong>还没有批注</strong>选中文字后添加标记，<br/>或框选图片和表格。</div>}
      {groups.map(([title,notes]) => <details open key={title}>
        <summary><ChevronRight/>{title}<small>{notes.length}</small></summary>
        {notes.map(n => <article key={n.id} className={`${outline ? 'compact' : 'card'} ${active === n.id ? 'selected' : ''}`}>
          <div className="note-body" tabIndex={0} role="button" onClick={() => jump(n)}
            onKeyDown={e => e.key === 'Enter' && jump(n)}>
            {!outline && <div className="meta"><i style={{background:n.color}}/>{labels[n.kind]}{n.segments && ' · '+pageRange(n)}
              <time>{new Date(n.updatedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time></div>}
            {outline ? <div className="compact-line"><i style={{background:n.color}}/><span>{n.body || n.quote}</span><small>{n.page}</small></div> :
              <>
                {n.image ? <img src={n.image} alt={labels[n.kind]}/> : <blockquote style={{ borderColor:n.color }}>{n.quote}</blockquote>}
                {n.body && <Markdown body={n.body}/>}
              </>}
          </div>
          {active === n.id && <div className="card-tools">
            <Palette color={n.color} choose={c => recolor(n.id,c)}/>
            <button title="编辑批注" onClick={() => edit(n)}><Pencil/></button>
            <button title="删除批注" onClick={() => remove(n.id)}><Trash2/></button>
          </div>}
        </article>)}
      </details>)}
    </div>
  </aside>
}

export function Editor({note,save,close,ocr,settings}: {
  note:Note; save(n:Note):void; close():void; ocr:OcrConfig; settings():void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const element = ref.current!
    element.showModal()
    element.querySelector('textarea')?.focus()
    return ()=>element.close()
  },[])
  const [recognizing,setRecognizing] = useState(false)
  const [error,setError] = useState('')
  async function recognize() {
    if (!note.image || recognizing) return
    setRecognizing(true)
    setError('')
    try {
      const result = await window.folia.recognize(ocr,note.image)
      setBody(prev=>prev ? prev+'\n\n'+result : result)
      setPreview(false)
    } catch (e) {setError(e instanceof Error ? e.message.replace(/^.*?Error:\s*/,'') : '文字识别失败')}
    finally {setRecognizing(false)}
  }
  const [body,setBody] = useState(note.body)
  const [color,setColor] = useState(note.color)
  const [preview,setPreview] = useState(false)
  const submit = () => !recognizing && save({...note,body,color,updatedAt:new Date().toISOString()})
  return <dialog ref={ref} aria-label="编辑批注" className="editor" onCancel={close} onKeyDown={e => {
    e.stopPropagation()
    if (e.key === 'Enter' && e.ctrlKey) {e.preventDefault(); submit()}
  }}>
      <header><strong>{note.kind === 'ink' ? '手写笔迹' : note.image ? '图表摘录' : '文字批注'}</strong><small>第 {pageRange(note)} 页</small><button title="关闭" onClick={close}><X/></button></header>
      {note.image ? <img src={note.image} alt={labels[note.kind]}/> : <blockquote style={{borderColor:color}}>{note.quote}</blockquote>}
      {note.kind==='box' && <div className="ocr-row">
        <button disabled={recognizing} onClick={ocr.mode==='off' ? settings : recognize}>
          <ScanText/>{recognizing ? '识别中…' : ocr.mode==='off' ? '配置 OCR' : ocr.mode==='windows' ? '本机识别文字' : '发送选区识别'}
        </button>
        {ocr.mode==='api' && <small>{ocr.url || '请先在设置中填写接口地址'}</small>}
        {error && <span role="alert">{error}</span>}
      </div>}
      <div className="edit-tabs"><button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>编辑</button>
        <button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>预览</button><small>Markdown</small></div>
      {preview ? <div className="preview"><Markdown body={body}/></div> :
        <textarea autoFocus value={body} onChange={e => setBody(e.target.value)} placeholder="记录你的想法…"/>}
      <footer><Palette color={color} choose={setColor}/><button onClick={close}>取消</button>
        <button className="primary" disabled={recognizing} onClick={submit}>保存批注</button></footer>
  </dialog>
}
