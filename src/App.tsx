import { useEffect, useRef, useState } from 'react'
import {
  Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Download, FileJson, FileText, FolderOpen,
  Highlighter, Maximize, Minus, Moon, PanelLeft, PanelRight, Plus, Scan, Search, SquarePen,
  Strikethrough, Sun, Table2, Underline, Undo2, Upload, Waves, X, ShieldCheck, MousePointer2
} from 'lucide-react'
import { colors, labels, type Book, type Color, type Format, type Kind, type Note, type Theme } from '../electron/model'
import { type DocumentView, type Location, loadPdf } from './pdf'
import { Reader, type SelectionInfo } from './Reader'
import { Editor, Navigation, Notes, Palette, type Tab } from './Panels'

const bridge = window.folia
const tools = { highlight:Highlighter, underline:Underline, strike:Strikethrough, wave:Waves, note:SquarePen }
const shortcuts: Partial<Record<Kind,string>> = {highlight:' (H)',underline:' (U)'}
function errorText(error: unknown) {
  return error instanceof Error ? error.message.replace(/^.*?Error:\s*/, '') : String(error)
}
function PageInput({page,total,go}:{page:number,total:number,go(n:number):void}) {
  const [draft,setDraft] = useState<string>()
  return <form onSubmit={e => {
    e.preventDefault()
    const value = Number(draft)
    if (Number.isInteger(value)) go(Math.min(total,Math.max(1,value)))
    e.currentTarget.querySelector('input')!.blur()
  }}>
    <input title="跳转页码" inputMode="numeric" value={draft ?? page}
      onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value.replace(/\D/g,''))}
      onBlur={() => setDraft(undefined)}/> <span>/</span> {total}
  </form>
}

export default function App() {
  const [doc, setDoc] = useState<DocumentView>()
  const [book, setBook] = useState<Book>()
  const [theme, setTheme] = useState<Theme>('light')
  const [target, setTarget] = useState<Location>({page:1})
  const [left,setLeft] = useState(true)
  const [right,setRight] = useState(true)
  const [tab,setTab] = useState<Tab>('toc')
  const [selection,setSelection] = useState<SelectionInfo>()
  const [active,setActive] = useState<string>()
  const [color,setColor] = useState<Color>(colors[0])
  const [editing,setEditing] = useState<Note>()
  const [drawing,setDrawing] = useState(false)
  const [dragging,setDragging] = useState(false)
  const [menu,setMenu] = useState(false)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('已保存')
  const [notice,setNotice] = useState('')
  const noticeTimer = useRef(0)
  const timer = useRef(0)
  const latest = useRef<Book>(undefined)
  const unsaved = useRef(false)
  const history = useRef<Pick<Book,'notes'|'bookmarks'>[]>([])
  const [undoCount,setUndoCount] = useState(0)
  const lastDoc = useRef<DocumentView>(undefined)

  function say(message:string) {
    setNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 4600)
  }
  async function flush() {
    window.clearTimeout(timer.current)
    const snapshot = latest.current
    if (!snapshot || !unsaved.current) return
    try {
      await bridge.save(snapshot)
      if (snapshot === latest.current) {
        unsaved.current = false
        setStatus('已保存')
      }
    } catch (error) {
      setStatus('保存失败 · 重试')
      throw error
    }
  }
  const retry = () => flush().catch(error => say(errorText(error)))
  function update(next:Book, immediate = true) {
    latest.current = next
    unsaved.current = true
    setBook(prev => immediate || prev?.page !== next.page || prev.zoom !== next.zoom ? next : prev)
    window.clearTimeout(timer.current)
    if (immediate) {
      setStatus('保存中…')
      void retry()
    } else timer.current = window.setTimeout(retry, 650)
  }
  function position(page:number,offset:number) {
    const b = latest.current
    if (b && (b.page !== page || Math.abs(b.offset - offset) > 0.0005)) {
      update({...b,page,offset},false)
    }
  }
  function change(patch:Partial<Pick<Book,'notes'|'bookmarks'>>, undo = true) {
    const b = latest.current!
    if (undo) {
      history.current.push({notes:b.notes,bookmarks:b.bookmarks})
      if (history.current.length > 60) history.current.shift()
    }
    setUndoCount(history.current.length)
    update({...b,...patch})
  }
  function undo() {
    const previous = history.current.pop()
    if (previous) {
      change(previous,false)
      setActive(undefined)
      say('已撤销上一步')
    }
  }
  async function open(file?:File, mode:'choose'|'last' = 'choose') {
    if (busy || editing) return
    setBusy(true)
    setMenu(false)
    try {
      await flush()
      const result = file ? await bridge.dropped(file) : await bridge.open(mode)
      if (!result) return
      const next = await loadPdf(result.data)
      const repaired = await bridge.activate(result.book.id, next.pages.length).catch(async error => {
        await next.pdf.loadingTask.destroy()
        throw error
      })
      const b = repaired ?? result.book
      const prev = lastDoc.current
      lastDoc.current = next
      history.current = []
      setUndoCount(0)
      setTab('toc')
      setActive(undefined)
      setSelection(undefined)
      setDrawing(false)
      setTarget({page:b.page,offset:b.offset})
      setDoc(next)
      update(b)
      document.title = b.name + '  ·  页笺 Folia'
      if (prev) void prev.pdf.loadingTask.destroy()
      if (repaired) say('发现越界页码，已保留原始笔记副本并恢复有效内容')
      else if (result.recovered) say('笔记已从备份恢复，损坏文件已另存')
    } catch (e) { say(errorText(e)) }
    finally { setBusy(false) }
  }
  useEffect(() => {
    void bridge.theme().then(setTheme).catch(e => say(errorText(e)))
    void open(undefined,'last')
  }, [])
  useEffect(() => {
    function exit(e: BeforeUnloadEvent) {
      if ((unsaved.current && latest.current && !bridge.saveOnExit(latest.current)) || editing) e.preventDefault()
    }
    window.addEventListener('beforeunload',exit)
    return () => window.removeEventListener('beforeunload',exit)
  }, [editing])

  function go(to:Location) {
    if (!doc || !doc.pages[to.page - 1]) return
    setTarget(to)
    setSelection(undefined)
    setActive(undefined)
  }
  function zoom(value:number) {
    if (!latest.current) return
    setSelection(undefined)
    update({...latest.current,zoom:Math.min(4,Math.max(0.4,Math.round(value*100)/100))},false)
  }
  function bookmark(page:number) {
    const list = book!.bookmarks
    change({bookmarks: list.includes(page) ? list.filter(p => p !== page) : [...list,page].sort((a,b) => a-b)})
  }
  function pick(id:string) {
    setRight(true)
    setActive(id)
    setSelection(undefined)
  }
  function saveNote(note:Note) {
    const list = latest.current!.notes
    change({notes:list.some(n => n.id === note.id) ? list.map(n => n.id === note.id ? note : n) : [...list,note]})
    setEditing(undefined)
    pick(note.id)
  }
  function add(kind:Kind, info = selection) {
    if (!info) { say('请先选中一段文字'); return }
    const {page,rects,quote,image} = info
    const time = new Date().toISOString()
    const note = {id:crypto.randomUUID(),kind,color,page,rects,quote,image,createdAt:time,updatedAt:time,body:''}
    window.getSelection()?.removeAllRanges()
    setSelection(undefined)
    if (kind === 'note' || kind === 'box') setEditing(note)
    else saveNote(note)
  }
  function select(value?:SelectionInfo) {
    if (value?.image) { setDrawing(false); add('box', value); return }
    setActive(undefined)
    setSelection(value)
  }
  function remove(id:string) {
    change({notes:book!.notes.filter(n => n.id !== id)})
    setActive(undefined)
    say('批注已删除 · Ctrl+Z 撤销')
  }
  function search() {
    setLeft(true)
    setTab('search')
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#search')?.focus())
  }
  async function transfer(format?:Format) {
    setMenu(false)
    setBusy(true)
    try {
      await flush()
      if (format) {
        if (await bridge.exportFile(format)) say('导出完成')
      } else {
        const result = await bridge.importFile()
        if (!result) return
        if (result.book) {
          history.current = []
          setUndoCount(0)
          update(result.book)
        }
        say('已合并 ' + result.count + ' 份文档的笔记')
      }
    } catch(e) { say(errorText(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => {
    function key(e:KeyboardEvent) {
      if (busy || editing || e.isComposing) return
      if (e.key === 'Escape') {
        setMenu(false); setDrawing(false); setSelection(undefined); setActive(undefined)
        window.getSelection()?.removeAllRanges()
        return
      }
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return
      const k = e.key.toLowerCase()
      if (e.ctrlKey && k === 'o') {e.preventDefault(); void open(); return}
      if (!book) return
      if (e.ctrlKey) {
        if (k === 'z') undo()
        else if (k === 'f') search()
        else if (k === '=' || k === '+') zoom(book.zoom+0.1)
        else if (k === '-') zoom(book.zoom-0.1)
        else if (k === '0') zoom(1)
        else return
        e.preventDefault()
      } else if (!e.altKey) {
        if (k === 'h' || k === 'u') add(k === 'h' ? 'highlight' : 'underline')
        if (k === 'delete' && active) remove(active)
      }
    }
    window.addEventListener('keydown',key)
    return () => window.removeEventListener('keydown',key)
  })
  const bookmarked = book?.bookmarks.includes(book.page)
  return <main data-theme={theme}
    onPointerDown={e => { if (!(e.target as Element).closest('.menu-wrap')) setMenu(false) }}
    onDragOver={e => {e.preventDefault(); if (!editing) setDragging(true)}}
    onDragLeave={e => {if (!e.relatedTarget) setDragging(false)}}
    onDrop={e => {
      e.preventDefault(); setDragging(false)
      const file = e.dataTransfer.files[0]
      if (file) void open(file)
    }}>
    <header className="bar">
      <div className="brand"><img src="./folia.png" alt=""/>页笺</div>
      <button title="打开 PDF (Ctrl+O)" onClick={() => open()}><FolderOpen/><span>打开</span></button>
      {book && <div className="filename" title={book.name}><FileText/>{book.name}</div>}
      <div className="grow"/>
      {book && <button className="save" onClick={retry}>{status === '已保存' && <Check/>}{status}</button>}
      <button title={theme === 'light' ? '切换深色' : '切换浅色'} onClick={async () => {
        const next = theme === 'light' ? 'dark' : 'light'
        setTheme(next)
        try { await bridge.setTheme(next) } catch (e) { say(errorText(e)) }
      }}>{theme === 'light' ? <Moon/> : <Sun/>}</button>
      <div className="menu-wrap">
        <button className="primary" onClick={() => setMenu(!menu)}><Download/>导出<ChevronDown/></button>
        {menu && <div className="menu">
          <button disabled={!book} onClick={() => transfer('md')}><FileText/>Markdown 笔记</button>
          <button disabled={!book} onClick={() => transfer('tsv')}><Table2/>Anki TSV</button>
          <hr/>
          <button onClick={() => transfer('json')}><FileJson/>备份全部笔记</button>
          <button onClick={() => transfer()}><Upload/>导入 JSON 备份</button>
        </div>}
      </div>
    </header>
    {book && doc ? <>
      <div className="toolbar">
        <button title="目录与书签" className={left?'on':''} onClick={() => setLeft(!left)}><PanelLeft/></button>
        <button title="全文搜索 (Ctrl+F)" onClick={search}><Search/></button>
        <div className="divider"/>
        <button title="上一页" disabled={book.page === 1} onClick={() => go({page:book.page-1})}><ChevronLeft/></button>
        <PageInput page={book.page} total={doc.pages.length} go={page => go({page})}/>
        <button title="下一页" disabled={book.page === doc.pages.length} onClick={() => go({page:book.page+1})}><ChevronRight/></button>
        <button title={bookmarked?'移除当前页书签':'添加书签'} className={bookmarked?'on':''} onClick={() => bookmark(book.page)}>
          <Bookmark fill={bookmarked ? 'currentColor' : 'none'}/>
        </button>
        <div className="grow"/>
        <button title="缩小" onClick={() => zoom(book.zoom-0.1)}><Minus/></button>
        <button title="恢复 100%" className="percent" onClick={() => zoom(1)}>{Math.round(book.zoom*100)}%</button>
        <button title="放大" onClick={() => zoom(book.zoom+0.1)}><Plus/></button>
        <button title="适合宽度" onClick={() => {
          const width = document.querySelector('.scroller')!.clientWidth - 48
          zoom(width / doc.pages[book.page-1].getViewport({scale:96/72}).width)
        }}><Maximize/></button>
        <div className="grow"/>
        <button title="选择文字" className={!drawing?'on':''} onClick={() => setDrawing(false)}><MousePointer2/></button>
        <button title="框选摘录" className={drawing?'on':''} onClick={() => {setDrawing(!drawing); setSelection(undefined)}}><Scan/>框选</button>
        <div className="divider"/>
        <button title="撤销 (Ctrl+Z)" disabled={!undoCount} onClick={undo}><Undo2/></button>
        <button title="批注栏" className={right?'on':''} onClick={() => setRight(!right)}><PanelRight/></button>
      </div>
      <div className="workspace" key={book.id}>
        {left && <Navigation tab={tab} change={setTab} doc={doc} book={book} go={go} bookmark={bookmark}
          clearMatch={() => {
            const position = latest.current
            if (target.hit && position) setTarget({page:position.page,offset:position.offset})
          }}/>}
        <Reader doc={doc} zoom={book.zoom} target={target} notes={book.notes} active={active}
          drawing={drawing} onPosition={position} onZoom={zoom} onSelect={select} onPick={pick} onError={say}/>
        {right && <Notes book={book} chapters={doc.chapters} active={active}
          jump={n => {go({page:n.page,rect:n.rects[0]});pick(n.id)}} edit={setEditing} remove={remove}
          recolor={(id,c) => saveNote({...book.notes.find(n=>n.id===id)!,color:c,updatedAt:new Date().toISOString()})}/>}
      </div>
      <div className="progress"><div style={{width:(100*book.page/doc.pages.length)+'%'}}/></div>
      {selection && <div className="selection" style={{ left:Math.max(12,Math.min(innerWidth-392,selection.x-185)),
        top:Math.max(110,Math.min(innerHeight-60,selection.y-56)) }} onMouseDown={e=>e.preventDefault()}>
        {Object.entries(tools).map(([key,Icon]) => <button key={key} title={labels[key as Kind] + (shortcuts[key as Kind] || '')}
          onClick={() => add(key as Kind)}><Icon/></button>)}
        <div className="divider"/><Palette color={color} choose={setColor}/>
        <button title="取消选择" onClick={() => setSelection(undefined)}><X/></button>
      </div>}
      {editing && <Editor note={editing} close={() => setEditing(undefined)} save={saveNote}/>}
    </> : <section className="welcome">
      <div className="drop-zone">
        <img src="./folia.png" alt="页笺图标"/>
        <h1>页笺 <span>Folia</span></h1>
        <p>把 PDF 拖到这里，开始阅读和批注</p>
        <button className="primary" onClick={() => open()}><FolderOpen/>打开 PDF <kbd>Ctrl O</kbd></button>
        <small><ShieldCheck/>文档与笔记仅保存在本机</small>
      </div>
    </section>}
    {busy && <div className="veil">正在处理…</div>}
    {dragging && <div className="veil drag">松开以打开 PDF</div>}
    {notice && <div role="status" className="toast">{notice}</div>}
  </main>
}
