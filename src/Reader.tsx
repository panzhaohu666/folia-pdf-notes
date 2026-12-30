import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { TextLayer, type PageViewport, type PDFPageProxy } from 'pdfjs-dist'
import { selectedParts } from './selection'
import { notesAt, type Segment, type Note, type Rect } from '../electron/model'
import { type DocumentView, type Location, rangeForHit, rectangles } from './pdf'
import { InkInput, InkMark, type Pen } from './Ink'

export interface SelectionInfo {
  page: number
  rects: Rect[]
  quote: string
  x: number
  y: number
  image?: string
  segments?: Segment[]
  anchor?: [number, number]
}
export interface Props {
  doc: DocumentView
  zoom: number
  target: Location
  notes: Note[]
  active?: string
  drawing: boolean
  pen?: Pen
  onPosition(page: number, offset: number): void
  onZoom(zoom: number): void
  onSelect(value?: SelectionInfo): void
  onPick(id: string): void
  onError(message: string): void
}
type PdfProps = Pick<Props, 'active' | 'notes' | 'drawing' | 'pen' | 'onSelect' | 'onPick' | 'onError'> & {
  page: PDFPageProxy
  top: number
  scale: number
  search?: Location
  located: RefObject<Location | undefined>
}

function viewportBox(view: PageViewport, [x,y,a,b]: Rect) {
  return box([...view.convertToViewportPoint(x,y), ...view.convertToViewportPoint(a,b)])
}

function box(rect: number[]) {
  const [a, b, c, d] = rect
  return { left: Math.min(a,c), top: Math.min(b,d), width: Math.abs(c-a), height: Math.abs(d-b) }
}

function PdfPage({ page, top, scale, search, located, active, notes, drawing, pen, onSelect, onPick, onError }: PdfProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const view = useMemo(() => page.getViewport({ scale }), [page, scale])
  const [layer, setLayer] = useState<TextLayer>()
  const [matches, setMatches] = useState<Rect[]>([])
  const [drag, setDrag] = useState<Rect>()
  const [error, setError] = useState('')
  const number = page.pageNumber
  const inkNotes = notes.filter(n => n.kind === 'ink' && n.ink)

  useEffect(() => {
    let disposed = false
    const el = canvas.current!, container = text.current!
    const ratio = Math.min(Math.max(1.5, devicePixelRatio), Math.sqrt(12e6 / (view.width * view.height)))
    el.width = Math.ceil(view.width * ratio)
    el.height = Math.ceil(view.height * ratio)
    container.replaceChildren()
    const task = page.render({ canvas: el, viewport: view, transform: [ratio, 0, 0, ratio, 0, 0] })
    const strings = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport: view })
    task.promise.then(() => { if (!disposed) el.dataset.rendered = 'true' }).catch(e => {
      if (!disposed) setError(String(e))
    })
    strings.render().then(() => { if (!disposed) setLayer(strings) }).catch(e => {
      if (!disposed) setError('文字层加载失败 ' + String(e))
    })
    return () => {
      disposed = true
      task.cancel()
      strings.cancel()
      // 延迟释放解码缓存，避免缩放时打断同页的新渲染。
      if (!el.isConnected) page.cleanup()
    }
  }, [page, view])

  useEffect(() => {
    if (!search?.hit || !layer) { setMatches([]); return }
    const range = rangeForHit(layer.textDivs, search.hit)
    if (!range) { setMatches([]); return }
    setMatches(rectangles(range, canvas.current!.getBoundingClientRect(), page, scale))
    // 每次点击只滚动一次。缩放或滚回这一页时只恢复标记。
    if (located.current === search) return
    located.current = search
    const r = range.getBoundingClientRect()
    const scroller = canvas.current!.closest('.scroller')!
    const area = scroller.getBoundingClientRect()
    scroller.scrollTop += r.top - area.top - Math.min(130, area.height / 4)
    if (r.left < area.left || r.right > area.right) scroller.scrollLeft += r.left - area.left - 60
  }, [search, located, layer, page, scale])

  function point(e: PointerEvent) {
    const b = canvas.current!.getBoundingClientRect()
    return [Math.max(0, Math.min(b.width, e.clientX - b.left)), Math.max(0, Math.min(b.height, e.clientY - b.top))]
  }
  function end(e: PointerEvent) {
    if (!drag) return
    setDrag(undefined)
    const [x, y] = point(e)
    const b = box([drag[0], drag[1], x, y])
    if (b.width < 5 || b.height < 5) return
    const pageCanvas = canvas.current!
    if (!pageCanvas.dataset.rendered) { onError('当前页仍在渲染，请稍候再框选'); return }
    const ratio = pageCanvas.width / view.width
    const crop = document.createElement('canvas')
    const output = Math.min(ratio, 1600 / Math.max(b.width, b.height))
    crop.width = Math.round(b.width * output)
    crop.height = Math.round(b.height * output)
    crop.getContext('2d')!.drawImage(pageCanvas, b.left * ratio, b.top * ratio, b.width * ratio, b.height * ratio,
      0, 0, crop.width, crop.height)
    const a = view.convertToPdfPoint(b.left, b.top)
    const c = view.convertToPdfPoint(b.left + b.width, b.top + b.height)
    onSelect({ page: number, quote: '图表摘录', rects: [[a[0], a[1], c[0], c[1]]],
      image: crop.toDataURL(), x: e.clientX, y: e.clientY })
  }
  return <div className="paper" data-page={number} style={{ top, width: view.width, height: view.height,
    ['--total-scale-factor' as string]: view.scale * view.userUnit }}>
    <canvas ref={canvas} />
    <div ref={text} className="textLayer" />
    {notes.map(n => n.kind !== 'ink' && n.rects.map((rect, i) => <div key={n.id + i} data-note={n.id}
      className={`mark ${n.kind} ${n.id === active ? 'active' : ''}`}
      style={{ ...viewportBox(view, rect), color: n.color }}
      title={n.body || n.quote} onClick={() => onPick(n.id)} />))}
    {matches.map((rect,i) => <div className="match" key={i} style={viewportBox(view, rect)} />)}
    {!!inkNotes.length && <svg className="ink-layer" viewBox={`0 0 ${view.width} ${view.height}`}>
      <g transform={`matrix(${view.transform.join(' ')})`}>
        {inkNotes.map(n => <InkMark key={n.id} note={n} selected={n.id === active} onPick={onPick}/>)}
      </g>
    </svg>}
    {pen && <InkInput page={number} view={view} pen={pen}/>}
    {drawing && <div className="draw" onPointerDown={e => {
      e.currentTarget.setPointerCapture(e.pointerId)
      const [x,y] = point(e)
      setDrag([x,y,x,y])
    }} onPointerMove={e => {
      if (!drag) return
      const [x,y] = point(e)
      setDrag([drag[0], drag[1], x,y])
    }} onPointerUp={end} onPointerCancel={() => setDrag(undefined)}>
      {drag && <div style={box(drag)} />}
    </div>}
    {error && <div className="page-error">{error}</div>}
  </div>
}

export function Reader(props: Props) {
  const { doc, zoom, target, onZoom, onPosition } = props
  const scale = zoom * 96 / 72
  const scroller = useRef<HTMLDivElement>(null)
  const selecting = useRef(false)
  const [visible, setVisible] = useState([target.page - 1, target.page + 2])
  const pos = useRef({ page: target.page, offset: target.offset ?? 0 })
  const lastTarget = useRef<Location>(undefined)
  const located = useRef<Location>(undefined)
  const layout = useMemo(() => {
    let height = 22, width = 0
    const items = doc.pages.map(page => {
      const view = page.getViewport({ scale })
      const top = height
      height += view.height + 18
      width = Math.max(width, view.width)
      return { page, view, top }
    })
    const last = items.at(-1)!
    return { height, last: last.top - 22, width: width + 32, items }
  }, [doc, scale])
  function update() {
    const el = scroller.current!
    const y = el.scrollTop + 22
    // scrollTop 按物理像素取整，PDF 各页的累计高度通常有小数。
    const start = Math.max(0, layout.items.findLastIndex(item => item.top <= y + 0.75))
    const end = layout.items.findLastIndex(item => item.top <= y + el.clientHeight)
    const row = layout.items[start]
    pos.current = { page: start + 1, offset: Math.min(1, Math.max(0, (y - row.top) / row.view.height)) }
    onPosition(pos.current.page, pos.current.offset)
    setVisible(old => selecting.current ? [Math.min(old[0],start-1),Math.max(old[1],end+2)] :
      old[0] === start - 1 && old[1] === end + 2 ? old : [start - 1, end + 2])
  }
  useLayoutEffect(() => {
    const el = scroller.current!
    const dest: Location = lastTarget.current === target ? pos.current : target
    lastTarget.current = target
    const item = layout.items[dest.page - 1]
    if (!item) return
    const rect = dest.rect && viewportBox(item.view, dest.rect)
    const delta = rect ? Math.max(0, rect.top - 125) : (dest.offset ?? 0) * item.view.height
    el.scrollTop = Math.ceil(item.top - 22 + delta)
    el.scrollLeft = rect ? (el.scrollWidth - item.view.width) / 2 + rect.left - 100 :
      Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [layout, target])
  useEffect(() => {
    const el = scroller.current!
    function zoomWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      onZoom(zoom + (e.deltaY > 0 ? -0.1 : 0.1))
    }
    el.addEventListener('wheel', zoomWheel, { passive: false })
    return () => el.removeEventListener('wheel', zoomWheel)
  }, [zoom, onZoom])
  useEffect(()=>{
    const done = ()=>{selecting.current=false}
    window.addEventListener('mouseup',done)
    window.addEventListener('blur',done)
    return ()=>{window.removeEventListener('mouseup',done);window.removeEventListener('blur',done)}
  },[])
  function selection() {
    if (props.drawing || props.pen) return
    const info = selectedParts(scroller.current!,'.textLayer',(layer,part,page)=>{
      const bounds=layer.parentElement!.querySelector('canvas')!.getBoundingClientRect()
      return {page,rects:rectangles(part,bounds,doc.pages[page-1],scale)}
    })
    if (info) props.onSelect(info)
  }
  return <div ref={scroller} className="scroller" onScroll={update} onMouseUp={selection} onMouseDown={e=>{
    props.onSelect()
    selecting.current = !!(e.target as Element).closest('.textLayer')
  }}>
    <div className="sheets" style={{ height: layout.height, minHeight: `calc(100% + ${layout.last}px)`, minWidth: layout.width }}>
      {layout.items.slice(Math.max(visible[0], 0), visible[1] + 1).map(({ page, top }) =>
        <PdfPage key={page.pageNumber + '-' + scale} {...props} page={page} top={top} scale={scale}
          notes={notesAt(props.notes,page.pageNumber)}
          located={located} search={target.hit && target.page === page.pageNumber ? target : undefined} />)}
    </div>
  </div>
}
