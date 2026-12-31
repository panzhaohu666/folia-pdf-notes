import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { ArrowLeft, BookOpen, ChevronRight, ChevronsDownUp, ChevronsUpDown, Maximize, Minus, Network, Plus, RotateCcw } from 'lucide-react'
import { labels, type Book, type Note } from '../electron/model'
import { outlineTree, type Branch } from '../electron/outline'
import { AiMap, type AiMapProps } from './AiMap'
import './mindmap.css'

interface Props extends Omit<AiMapProps,'id'> {
  book: Book
  jump(note: Note): void
  close(): void
}
interface Point { x: number; y: number }
type Offsets = Record<string, Point>
interface Placed extends Point { branch: Branch; width: number; parent?: Placed }
const widths = {book:196, chapter:176, page:112, note:248}
const zero = {x:0, y:0}

function readOffsets(key: string): Offsets {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}')
    return Object.fromEntries(Object.entries<Point>(data).filter(([,p]) => p && Number.isFinite(p.x) && Number.isFinite(p.y)))
  } catch (error) {
    console.warn('无法还原导图布局', error)
    return {}
  }
}

// 先按可见叶节点排版，再叠加各级相对位移。移动父节点时整个分支一起移动。
function arrange(root: Branch, folded: Set<string>, offsets: Offsets) {
  const nodes: Placed[] = []
  let top = 0
  function place(branch: Branch, parent?: Placed, dy = 0) {
    const start = top
    const delta = offsets[branch.id] ?? zero
    const x = (parent ? parent.x + parent.width + 60 : 0) + delta.x
    const node: Placed = {branch, x, y:0, width:widths[branch.kind], parent}
    nodes.push(node)
    dy += delta.y
    if (!branch.children.length || folded.has(branch.id)) top += 98
    else for (const child of branch.children) place(child, node, dy)
    node.y = (start + top) / 2 + dy
  }
  place(root)
  return nodes
}

function link(node: Placed) {
  const from = node.parent!
  const a = from.x + from.width, b = node.x
  const mid = (a + b) / 2
  return `M ${a} ${from.y} C ${mid} ${from.y}, ${mid} ${node.y}, ${b} ${node.y}`
}

export function MindMap({ book, doc, config, jumpPage, settings, jump, close }: Props) {
  const {chapters}=doc
  const [ai,setAi]=useState(false)
  const root = useMemo(() => outlineTree(book, chapters), [book, chapters])
  const key = 'folia.map.' + book.id
  const [offsets, setOffsets] = useState<Offsets>(() => readOffsets(key))
  const [folded, setFolded] = useState(new Set<string>())
  const [view, setView] = useState({x:0,y:0,scale:1})
  const nodes = useMemo(() => arrange(root,folded,offsets), [root,folded,offsets])
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{id?:string; pointer:number; start:Point; origin:Point; next?:Offsets}>(undefined)
  const moved = useRef(false)

  function fit(items: Placed[], minScale = .2) {
    const {clientWidth:w, clientHeight:h} = stage.current!
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    for (const n of items) {
      left = Math.min(left,n.x)
      right = Math.max(right,n.x + n.width)
      top = Math.min(top,n.y - 40)
      bottom = Math.max(bottom,n.y + 40)
    }
    const scale = Math.max(minScale, Math.min(1, (w-96)/(right-left), (h-120)/(bottom-top)))
    setView({scale,x:(w-(right+left)*scale)/2,y:(h-(bottom+top)*scale)/2})
  }
  function zoom(value:number, x = stage.current!.clientWidth/2, y = stage.current!.clientHeight/2) {
    setView(v => {
      const scale = Math.min(2.5,Math.max(.2,value))
      return {scale,x:x-(x-v.x)*scale/v.scale,y:y-(y-v.y)*scale/v.scale}
    })
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    fit(nodes,.75)
    return () => el.close()
  }, [])

  function saveLayout(data:Offsets) {
    try {
      // 仅存节点编号和位移，原文、图片和批注不写入本地布局缓存。
      if (Object.keys(data).length) localStorage.setItem(key,JSON.stringify(data))
      else localStorage.removeItem(key)
    } catch (error) { console.warn('无法保存导图布局',error) }
  }
  function begin(e:PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return
    const button = (e.target as Element).closest<HTMLButtonElement>('.map-node')
    const id = button?.dataset.id
    const origin = id ? offsets[id] ?? zero : view
    moved.current = false
    drag.current = {pointer:e.pointerId, id, start:{x:e.clientX,y:e.clientY}, origin}
    const capture = button ?? e.currentTarget
    capture.setPointerCapture(e.pointerId)
  }
  function move(e:PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const dx = e.clientX-d.start.x, dy = e.clientY-d.start.y
    if (!moved.current && Math.hypot(dx,dy) < 4) return
    moved.current = true
    if (d.id) {
      d.next = {...offsets,[d.id]:{x:d.origin.x+dx/view.scale,y:d.origin.y+dy/view.scale}}
      setOffsets(d.next)
    } else setView({...view,x:d.origin.x+dx,y:d.origin.y+dy})
  }
  function end(e:PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (d?.pointer !== e.pointerId) return
    if (d.next) saveLayout(d.next)
    drag.current = undefined
  }
  function activate(node:Placed) {
    const {id,note} = node.branch
    if (note) { jump(note); return }
    const next = new Set(folded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    const after = arrange(root,next,offsets).find(n => n.branch.id === id)!
    setView({...view, y:view.y+(node.y-after.y)*view.scale})
    setFolded(next)
  }

  function leave(next:()=>void) {
    if(!ai || window.folia.confirmLeaveAi(book.id)) next()
  }
  return <dialog ref={dialog} className="mind-map" aria-label="思维导图"
    onCancel={e=>{e.preventDefault();leave(close)}}
    onKeyDown={e => e.stopPropagation()} onDragOver={e => {e.preventDefault(); e.stopPropagation()}}
    onDrop={e => {e.preventDefault(); e.stopPropagation()}}>
    <header className="map-bar">
      <button title="关闭思维导图" onClick={()=>leave(close)}><ArrowLeft/>返回阅读</button>
      <div className="divider"/>
      <div className="map-switch" role="group" aria-label="导图类型">
        <button aria-pressed={!ai} onClick={()=>leave(()=>setAi(false))}><Network/>批注导图</button>
        <button aria-pressed={ai} onClick={()=>setAi(true)}>AI 导图</button>
      </div>
      {!ai && <><small>{book.notes.length} 条批注</small>
      <div className="grow"/>
      <button title="缩小导图" onClick={() => zoom(view.scale/1.2)}><Minus/></button>
      <button title="恢复 100% 大小" className="map-scale" onClick={() => zoom(1)}>{Math.round(view.scale*100)}%</button>
      <button title="放大导图" onClick={() => zoom(view.scale*1.2)}><Plus/></button>
      <button title="适应窗口" onClick={() => fit(nodes)}><Maximize/></button>
      <div className="divider"/>
      <button title={folded.size ? '展开全部' : '折叠到页码'} onClick={() => {
        const next = folded.size ? new Set<string>() : new Set(nodes.filter(n => n.branch.kind === 'page').map(n => n.branch.id))
        setFolded(next)
        fit(arrange(root,next,offsets),.75)
      }}>{folded.size ? <ChevronsUpDown/> : <ChevronsDownUp/>}{folded.size ? '展开' : '折叠'}</button>
      <button title="重置布局" onClick={() => {
        setOffsets({}); saveLayout({}); setFolded(new Set()); fit(arrange(root,new Set(),{}),.75)
      }}><RotateCcw/>重置</button></>}
    </header>
    {ai && <AiMap id={book.id} doc={doc} config={config} settings={settings} jumpPage={jumpPage}/>}
    <div className="map-stage" hidden={ai} ref={stage} onPointerDown={begin} onPointerMove={move} onPointerUp={end}
      onPointerCancel={end} onLostPointerCapture={end} onWheel={e => {
        const r = e.currentTarget.getBoundingClientRect()
        zoom(view.scale * (e.deltaY > 0 ? .9 : 1/.9), e.clientX-r.left, e.clientY-r.top)
      }}>
      {!root.count ? <div className="map-empty"><Network/><strong>还没有批注</strong>返回阅读并添加批注后，导图会自动生成。</div> :
        <div className="map-plane" style={{transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}}>
          <svg aria-hidden="true">{nodes.slice(1).map(n =>
            <path key={n.branch.id} d={link(n)} stroke={n.branch.note?.color}/>)}</svg>
          {nodes.map(node => {
            const {branch:b} = node
            const note = b.note
            const preview = note ? [note.quote,note.body].filter(Boolean).join('\n') : b.title
            return <button className="map-node" data-id={b.id} data-kind={b.kind} key={b.id}
              style={{left:node.x,top:node.y,width:node.width,'--ink':note?.color} as CSSProperties}
              title={note ? preview : `${b.title} · ${b.count} 条批注`} aria-expanded={note ? undefined : !folded.has(b.id)}
              onClick={e => {if (e.detail === 0 || !moved.current) activate(node)}}
              onFocus={e => {
                if (!e.currentTarget.matches(':focus-visible')) return
                const r = e.currentTarget.getBoundingClientRect(), area = stage.current!.getBoundingClientRect()
                if (r.top < area.top || r.bottom > area.bottom || r.left < area.left || r.right > area.right)
                  setView({...view,x:area.width/2-(node.x+node.width/2)*view.scale,y:area.height/2-node.y*view.scale})
              }}>
              {note ? <>
                {note.image && <img src={note.image} alt="" draggable={false}/>}
                <span><small>{labels[note.kind]}</small><span className="map-label">{b.title}</span></span>
              </> : <>
                {b.kind === 'book' && <BookOpen/>}
                <span className="map-label">{b.title}</span>
                <span className="map-count">{b.count}</span>
                <ChevronRight/>
              </>}
            </button>
          })}
        </div>}
      {!!root.count && <div className="map-help">拖动节点调整布局 · 点击分支折叠 · 点击批注回到原文 · 滚轮缩放</div>}
    </div>
  </dialog>
}
