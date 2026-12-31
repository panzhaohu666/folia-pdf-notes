import { useEffect, useRef, useState } from 'react'
import {
  PenLine, Settings2, BookOpen, LibraryBig, Columns2, Network, FileCode2, ListTree, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Download, FileJson, FileText, FolderOpen,
  Highlighter, Maximize, Minus, Moon, PanelLeft, PanelRight, Plus, Scan, Search, SquarePen,
  Strikethrough, Sun, Table2, Underline, Undo2, Upload, Waves, X, ShieldCheck, MousePointer2
} from 'lucide-react'
import { colors, labels, type Book, type Color, type Format, type Kind, type Note, type Theme, type Slot, type ShelfItem, type OcrConfig, type DavConfig } from '../electron/model'
import { type DocumentView, type Location, loadPdf } from './pdf'
import { Reader, type SelectionInfo } from './Reader'
import { Editor, Navigation, Notes, Palette, type Tab } from './Panels'

import { EpubReader, loadEpub, type EpubDocument } from './Epub'
import { MindMap } from './MindMap'
import { Shelf, pdfCover } from './Shelf'
import { inkPreview, type Pen } from './Ink'
import { Password, type Prompt } from './Password'
import { Settings, type StoredAi } from './Settings'
import { defaultAi, type AiSettings } from '../electron/aiMap'

import { editMarks } from '../electron/changes'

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

type Doc = DocumentView | EpubDocument
function dispose(doc?:Doc) {
  if (doc?.kind === 'pdf') void doc.pdf.loadingTask.destroy()
  else doc?.destroy()
}

interface PaneHandle {
  flush():Promise<void>
  merge(books:Book[]):void
}
interface PaneProps {
  slot:Slot
  focused:boolean
  split:boolean
  theme:Theme
  focus():void
  setTheme(theme:Theme):void
  toggleSplit():void
  ocr:OcrConfig
  ai:AiSettings
  configureAi():void
  settings():void
  configuring:boolean
  panes:Map<Slot,PaneHandle>
}

export default function App() {
  const [theme,setTheme] = useState<Theme>('light')
  const [split,setSplit] = useState(false)
  const [settings,setSettings] = useState<'general'|'ai'|null>(null)
  const [ocr,setOcr] = useState<OcrConfig>({mode:'off',url:'',key:''})
  const [draftAi,setAi] = useState<AiSettings>(defaultAi)
  const [storedAi,setStoredAi]=useState<StoredAi>()
  const ai={...draftAi,useSavedKey:!!(storedAi && storedAi!=='unreadable' && !draftAi.key &&
    storedAi.url===draftAi.url && storedAi.custom===draftAi.custom)}
  useEffect(()=>{
    let active=true
    bridge.aiProfile().then(saved=>{
      if(!active) return
      setStoredAi(saved)
      if(saved) setAi({...saved,key:''})
    }).catch(()=>{if(active) setStoredAi('unreadable')})
    return ()=>{active=false}
  },[])
  const [dav,setDav] = useState<DavConfig>({url:'',username:'',password:''})
  const [focus,setFocus] = useState<Slot>(0)
  const panes = useRef(new Map<Slot,PaneHandle>()).current
  useEffect(()=>{ void bridge.theme().then(setTheme).catch(console.error) },[])
  async function sync() {
    await Promise.all([...panes.values()].map(p=>p.flush()))
    const result = await bridge.sync(dav)
    for (const pane of panes.values()) pane.merge(result.books)
    return result.count
  }
  return <main data-theme={theme} className={split ? 'split' : ''}>
    {([0,1] as const).slice(0,split ? 2 : 1).map(slot=><Pane key={slot} slot={slot}
      split={split} focused={focus===slot} focus={()=>setFocus(slot)} panes={panes}
      ocr={ocr} ai={ai} configuring={!!settings} settings={()=>setSettings('general')} configureAi={()=>setSettings('ai')}
      theme={theme} setTheme={setTheme} toggleSplit={()=>{setSplit(!split);setFocus(split ? 0 : 1)}}/>)}
    {settings && <Settings ocr={ocr} setOcr={setOcr} dav={dav} setDav={setDav} ai={ai} setAi={setAi}
      stored={storedAi} setStored={setStoredAi} focusAi={settings==='ai'} sync={sync} close={()=>setSettings(null)}/>}
  </main>
}

function Pane({slot,split,focused,focus,theme,setTheme,toggleSplit,panes,ocr,ai,settings,configureAi,configuring}:PaneProps) {
  const root = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<Doc>()
  const [book, setBook] = useState<Book>()
  const [shelf, setShelf] = useState<ShelfItem[]>()
  const [original,setOriginal]=useState(false)
  const [map, setMap] = useState(false)
  const [target, setTarget] = useState<Location>({page:1})
  const [left,setLeft] = useState(true)
  const [right,setRight] = useState(true)
  const [tab,setTab] = useState<Tab>('toc')
  const [selection,setSelection] = useState<SelectionInfo>()
  const [active,setActive] = useState<string>()
  const [color,setColor] = useState<Color>(colors[0])
  const [editing,setEditing] = useState<Note>()
  const [drawing,setDrawing] = useState(false)
  const [writing,setWriting] = useState(false)
  const [inkColor,setInkColor] = useState<Color>(colors[4])
  const [width,setWidth] = useState(3)
  const [dragging,setDragging] = useState(false)
  const [menu,setMenu] = useState(false)
  const [prompt,setPrompt] = useState<Prompt>()
  function askPassword(wrong:boolean) {
    return new Promise<string|null>(resolve=>setPrompt({wrong,respond(value){
      setPrompt(undefined)
      resolve(value)
    }}))
  }
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('已保存')
  const [notice,setNotice] = useState('')
  const noticeTimer = useRef(0)
  const timer = useRef(0)
  const latest = useRef<Book>(undefined)
  const unsaved = useRef(false)
  const history = useRef<Pick<Book,'notes'|'bookmarks'>[]>([])
  const [undoCount,setUndoCount] = useState(0)
  const lastDoc = useRef<Doc>(undefined)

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
      await bridge.save(slot,snapshot)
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
      update({...b,page,offset,progressAt:new Date().toISOString()},false)
    }
  }
  function change(patch:Partial<Pick<Book,'notes'|'bookmarks'>>, undo = true) {
    const b = latest.current!
    if (undo) {
      history.current.push({notes:b.notes,bookmarks:b.bookmarks})
      if (history.current.length > 60) history.current.shift()
    }
    setUndoCount(history.current.length)
    update(editMarks(b,patch))
  }
  function undo() {
    const previous = history.current.pop()
    if (previous) {
      change(previous,false)
      setActive(undefined)
      say('已撤销上一步')
    }
  }
  const flushAll = () => Promise.all([...panes.values()].map(p=>p.flush()))
  function merge(books:Book[]) {
    const next = books.find(b=>b.id === latest.current?.id)
    if (!next) return
    if (next.page !== latest.current?.page || next.offset !== latest.current.offset) {
      setTarget({page:next.page,offset:next.offset})
    }
    history.current = []
    setUndoCount(0)
    setActive(undefined)
    update(next)
  }
  useEffect(()=>{
    panes.set(slot,{flush,merge})
    return ()=>{ panes.delete(slot) }
  })
  useEffect(()=>{
    setLeft(!split)
    setRight(!split)
    setSelection(undefined)
  },[split])
  async function closeSplit() {
    if (busy || editing) return
    try {
      await flush()
      await bridge.release(slot)
      dispose(lastDoc.current)
      toggleSplit()
    } catch (e) { say(errorText(e)) }
  }
  async function showShelf() {
    try {
      await flushAll()
      setShelf(await bridge.shelf())
    } catch(e) { say(errorText(e)) }
  }
  function jump(n:Note) {
    setMap(false)
    go({page:n.page,rect:n.rects[0],anchor:n.anchor})
    pick(n.id)
  }
  async function open(file?:File, mode:'choose'|'last'|'recent' = 'choose', id?:string) {
    if (busy || editing || map || (shelf && mode !== 'recent')) return
    setBusy(true)
    setMenu(false)
    try {
      await flush()
      const result = file ? await bridge.dropped(slot,file) : await bridge.open(slot,mode,id)
      if (!result) return
      const next = /\.epub$/i.test(result.book.name) ? await loadEpub(result.data) : await loadPdf(result.data,askPassword)
      const cover = next.kind === 'epub' ? next.cover :
        await pdfCover(next).catch(e => {console.warn('封面生成失败',e); return undefined})
      const repaired = await bridge.activate(slot,result.book.id, next.pages.length,cover).catch(error => {
        dispose(next)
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
      setWriting(false)
      setTarget({page:b.page,offset:b.offset})
      setOriginal(false)
      setDoc(next)
      update(b)
      if (!slot) document.title = b.name + '  ·  页笺 Folia'
      dispose(prev)
      if (repaired) say('发现越界页码，已保留原始笔记副本并恢复有效内容')
      else if (result.recovered) say('笔记已从备份恢复，损坏文件已另存')
    } catch (e) { say(errorText(e)) }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!slot) void open(undefined,'last')
  }, [])
  useEffect(() => {
    function exit(e: BeforeUnloadEvent) {
      if ((unsaved.current && latest.current && !bridge.saveOnExit(slot,latest.current)) || editing) e.preventDefault()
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
    if (split) setLeft(false)
    setActive(id)
    setSelection(undefined)
  }
  function commitInk(data:Parameters<Pen['commit']>[0]) {
    const time = new Date().toISOString()
    const note:Note = {...data,kind:'ink',id:crypto.randomUUID(),color:inkColor,quote:'手写笔迹',
      createdAt:time,updatedAt:time,body:''}
    change({notes:[...latest.current!.notes,note]})
  }
  function saveNote(note:Note) {
    if (note.kind === 'ink' && note.ink) note = {...note,image:inkPreview(note.ink,note.color)}
    const list = latest.current!.notes
    change({notes:list.some(n => n.id === note.id) ? list.map(n => n.id === note.id ? note : n) : [...list,note]})
    setEditing(undefined)
    pick(note.id)
  }
  function add(kind:Kind, info = selection) {
    if (!info) { say('请先选中一段文字'); return }
    const {page,rects,quote,image} = info
    const time = new Date().toISOString()
    const note = {id:crypto.randomUUID(),kind,color,page,rects,quote,image,anchor:info.anchor,segments:info.segments,createdAt:time,updatedAt:time,body:''}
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
    if (split) setRight(false)
    setTab('search')
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>('.search-box input')?.focus())
  }
  async function transfer(format?:Format|'pdf') {
    setMenu(false)
    setBusy(true)
    try {
      await flushAll()
      if(format==='pdf' && doc?.kind==='pdf' && book) {
        const {annotatedPdf}=await import('./pdfExport')
        const bytes=await annotatedPdf(doc,book,()=>bridge.confirmPdf())
        if(bytes && await bridge.savePdf(slot,book.id,bytes)) say('已另存带批注的 PDF')
      } else if (format && format!=='pdf') {
        const layouts = format==='json' ? Object.fromEntries(Object.keys(localStorage)
          .filter(k=>/^folia\.map\.[a-f0-9]{64}$/.test(k))
          .map(k=>[k.slice(10),JSON.parse(localStorage.getItem(k)!)])) : undefined
        if (await bridge.exportFile(slot,format,doc?.chapters ?? [],layouts)) say('导出完成')
      } else {
        const result = await bridge.importFile()
        if (!result) return
        for (const pane of panes.values()) pane.merge(result.books)
        for (const [id,layout] of Object.entries(result.layouts ?? {})) {
          localStorage.setItem('folia.map.'+id,JSON.stringify(layout))
        }
        say('已合并 ' + result.count + ' 份文档的笔记')
      }
    } catch(e) { say(errorText(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => {
    function key(e:KeyboardEvent) {
      if (!focused || configuring || busy || editing || map || shelf || e.isComposing) return
      if (e.key === 'Escape') {
        setMenu(false); setDrawing(false); setWriting(false); setSelection(undefined); setActive(undefined)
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
  return <div className={focused ? 'pane focused' : 'pane'} data-slot={slot} ref={root}
    onFocusCapture={focus} onPointerDownCapture={focus}
    onPointerDown={e => { if (!(e.target as Element).closest('.menu-wrap')) setMenu(false) }}
    onDragOver={e => {e.preventDefault(); if (!editing) setDragging(true)}}
    onDragLeave={e => {if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)}}
    onDrop={e => {
      e.preventDefault(); setDragging(false); focus()
      const file = e.dataTransfer.files[0]
      if (file) void open(file)
    }}>
    <header className="bar">
      {!slot && <div className="brand"><img src="./folia.png" alt=""/><span>页笺</span></div>}
      <button title="书库" onClick={showShelf}><LibraryBig/><span>书库</span></button>
      <button title="打开 PDF / EPUB (Ctrl+O)" aria-label="打开 PDF 或 EPUB" onClick={() => open()}><FolderOpen/><span>打开</span></button>
      {book && <div className="filename" title={book.name}>{doc?.kind === 'epub' ? <BookOpen/> : <FileText/>}<span>{book.name}</span></div>}
      <div className="grow"/>
      {book && <button className="save" onClick={retry}>{status === '已保存' && <Check/>}{status}</button>}
      {!split && <button title="双文档并排" onClick={toggleSplit}><Columns2/><span>并排</span></button>}
      {slot === 0 && <button title="设置" onClick={settings}><Settings2/></button>}
      <button title={theme === 'light' ? '切换深色' : '切换浅色'} onClick={async () => {
        const next = theme === 'light' ? 'dark' : 'light'
        setTheme(next)
        try { await bridge.setTheme(next) } catch (e) { say(errorText(e)) }
      }}>{theme === 'light' ? <Moon/> : <Sun/>}</button>
      <div className="menu-wrap">
        <button className="primary" onClick={() => setMenu(!menu)}><Download/>导出<ChevronDown/></button>
        {menu && <div className="menu">
          {doc?.kind==='pdf' && <button disabled={!book?.notes.length} onClick={()=>transfer('pdf')}><FileText/>带批注的 PDF</button>}
          <button disabled={!book} onClick={() => transfer('md')}><FileText/>Markdown 笔记</button>
          <button disabled={!book} onClick={() => transfer('tsv')}><Table2/>Anki TSV</button>
          <button disabled={!book} onClick={() => transfer('html')}><FileCode2/>HTML 笔记</button>
          <button disabled={!book} onClick={() => transfer('opml')}><ListTree/>OPML 大纲</button>
          <hr/>
          <button onClick={() => transfer('json')}><FileJson/>备份全部笔记</button>
          <button onClick={() => transfer()}><Upload/>导入 JSON 备份</button>
        </div>}
      </div>
      {slot === 1 && <button title="关闭右侧文档" onClick={closeSplit}><X/></button>}
    </header>
    {book && doc ? <>
      <div className="toolbar">
        <button title="目录与书签" className={left?'on':''} onClick={() => {setLeft(!left);if (split) setRight(false)}}><PanelLeft/></button>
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
        {doc.kind === 'pdf' && <button title="适合宽度" onClick={() => {
          const width = root.current!.querySelector('.scroller')!.clientWidth - 48
          zoom(width / doc.pages[book.page-1].getViewport({scale:96/72}).width)
        }}><Maximize/></button>}
        <div className="grow"/>
        {doc.kind==='epub' && <button title="原书样式" aria-pressed={original} className={original?'on':''}
          onClick={()=>{setSelection(undefined);setOriginal(!original)}}><BookOpen/><span>原书样式</span></button>}
        <button title="选择文字" className={!drawing&&!writing?'on':''} onClick={() => {setWriting(false);setDrawing(false)}}><MousePointer2/></button>
        {doc.kind === 'pdf' && <button title="框选摘录" className={drawing?'on':''} onClick={() => {setWriting(false); setDrawing(!drawing); setSelection(undefined)}}><Scan/><span>框选</span></button>}
        {doc.kind === 'pdf' && <button title="手写" className={writing?'on':''} onClick={()=>{
          setDrawing(false); setWriting(!writing); setSelection(undefined); setActive(undefined)
          window.getSelection()?.removeAllRanges()
        }}><PenLine/><span>手写</span></button>}
        <button title="思维导图" onClick={()=>{setSelection(undefined);setMap(true)}}><Network/><span>导图</span></button>
        <div className="divider"/>
        <button title="撤销 (Ctrl+Z)" disabled={!undoCount} onClick={undo}><Undo2/></button>
        <button title="批注栏" className={right?'on':''} onClick={() => {setRight(!right);if (split) setLeft(false)}}><PanelRight/></button>
      </div>
      {writing && <div className="pen-bar">
        <PenLine/><Palette color={inkColor} choose={setInkColor}/>
        {[1.5,3,5].map(w=><button key={w} className={width===w?'on':''} title={'笔宽 '+w+' pt'}
          onClick={()=>setWidth(w)}><i style={{height:w}}/>{w}</button>)}
        <button title="结束手写" onClick={()=>setWriting(false)}><Check/>完成</button>
      </div>}
      <div className="workspace" key={book.id}>
        {left && <Navigation tab={tab} change={setTab} doc={doc} book={book} go={go} bookmark={bookmark} slot={slot}
          ocr={ocr} settings={settings}
          clearMatch={() => {
            const position = latest.current
            if (target.hit && position) setTarget({page:position.page,offset:position.offset})
          }}/>}
        {doc.kind === 'pdf' ? <Reader doc={doc} zoom={book.zoom} target={target} notes={book.notes} active={active}
          pen={writing ? {color:inkColor,width,commit:commitInk} : undefined}
          drawing={drawing} onPosition={position} onZoom={zoom} onSelect={select} onPick={pick} onError={say}/> :
          <EpubReader original={original} doc={doc} go={go} zoom={book.zoom} target={target} notes={book.notes} active={active}
            drawing={false} onPosition={position} onZoom={zoom} onSelect={select} onPick={pick} onError={say}/>}
        {right && <Notes book={book} chapters={doc.chapters} active={active}
          jump={jump} edit={setEditing} remove={remove}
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
      {map && <MindMap book={book} doc={doc} config={ai} settings={configureAi}
        jumpPage={page=>{setMap(false);go({page})}} jump={jump} close={()=>setMap(false)}/>}
      {editing && <Editor note={editing} ocr={ocr} settings={settings} close={() => setEditing(undefined)} save={saveNote}/>}
    </> : <section className="welcome">
      <div className="drop-zone">
        <img src="./folia.png" alt="页笺图标"/>
        <h1>页笺 <span>Folia</span></h1>
        <p>把 PDF 或 EPUB 拖到这里，开始阅读和批注</p>
        <button className="primary" onClick={() => open()}><FolderOpen/>选择文档 <kbd>Ctrl O</kbd></button>
        <small><ShieldCheck/>默认离线，文档与笔记保存在本机</small>
      </div>
    </section>}
    {shelf && <Shelf items={shelf} choose={id=>{setShelf(undefined);void open(undefined,'recent',id)}} close={()=>setShelf(undefined)}/>}
    {prompt && <Password {...prompt}/>}
    {busy && <div className="veil">正在处理…</div>}
    {dragging && <div className="veil drag">松开以打开文档</div>}
    {notice && <div role="status" className="toast">{notice}</div>}
  </div>
}
