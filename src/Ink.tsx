import { useMemo, useRef, type PointerEvent } from 'react'
import type { PageViewport } from 'pdfjs-dist'
import type { Color, Note, Rect } from '../electron/model'
import './ink.css'

type Ink = NonNullable<Note['ink']>
export interface Pen {
  color: Color
  width: number
  commit(data: Pick<Note,'ink'|'rects'|'image'|'page'>): void
}

function bounds({points, width}: Ink): Rect {
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity
  for (const [x,y] of points) {
    left = Math.min(left,x)
    right = Math.max(right,x)
    top = Math.max(top,y)
    bottom = Math.min(bottom,y)
  }
  const r = width / 2
  return [left-r,top+r,right+r,bottom-r]
}

// 仅把这条笔迹绘入透明缩略图，不读取原文画布。PDF 纵轴朝上，页面还可能旋转。
export function inkPreview(ink: Ink, color: Color) {
  const [left,top,right,bottom] = bounds(ink)
  const rotation = ink.rotation ?? 0
  const [w,h] = rotation % 180 ? [top-bottom,right-left] : [right-left,top-bottom]
  const canvas = document.createElement('canvas')
  const scale = Math.min(4, 448/w, 176/h)
  canvas.width = Math.ceil(w*scale)+12
  canvas.height = Math.ceil(h*scale)+12
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width/2,canvas.height/2)
  ctx.rotate(rotation*Math.PI/180)
  ctx.scale(scale,-scale)
  ctx.translate(-(left+right)/2,-(top+bottom)/2)
  if (ink.points.length === 1) {
    ctx.fillStyle = color
    ctx.arc(...ink.points[0],ink.width/2,0,Math.PI*2)
    ctx.fill()
  } else {
    ctx.strokeStyle = color
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.lineWidth = ink.width
    ctx.moveTo(...ink.points[0])
    for (const [x,y] of ink.points) ctx.lineTo(x,y)
    ctx.stroke()
  }
  return canvas.toDataURL()
}

interface MarkProps { note: Note; selected: boolean; onPick(id:string): void }
export function InkMark({note,selected,onPick}: MarkProps) {
  const ink = note.ink!
  const coords = useMemo(() => ink.points.join(' '), [ink])
  const [left,top,right,bottom] = note.rects[0]
  return <g className={`mark ink ${selected ? 'active' : ''}`} data-note={note.id}
    stroke={note.color} strokeWidth={ink.width} onClick={() => onPick(note.id)}>
    <title>{note.body || note.quote}</title>
    {ink.points.length === 1 ?
      <circle cx={ink.points[0][0]} cy={ink.points[0][1]} r={ink.width/2} fill={note.color} stroke="none"/> :
      <polyline points={coords}/>}
    <rect x={Math.min(left,right)} y={Math.min(top,bottom)} width={Math.abs(right-left)} height={Math.abs(top-bottom)}
      stroke={selected ? '#186e64' : 'none'} strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>
  </g>
}

interface InputProps { view:PageViewport; page:number; pen:Pen }
export function InkInput({view,page,pen}:InputProps) {
  const draft = useRef<SVGPolylineElement>(null)
  const stroke = useRef<{pointer:number; ink:Ink}>(undefined)
  function sample(e:PointerEvent<SVGSVGElement>) {
    const line = stroke.current
    if (!line || e.pointerId !== line.pointer) return
    const rect = e.currentTarget.getBoundingClientRect()
    const coalesced = e.nativeEvent.getCoalescedEvents?.()
    const preview = draft.current!
    for (const event of coalesced?.length ? coalesced : [e.nativeEvent]) {
      const x = Math.max(0, Math.min(view.width, (event.clientX - rect.left) * view.width / rect.width))
      const y = Math.max(0, Math.min(view.height, (event.clientY - rect.top) * view.height / rect.height))
      const [a,b] = view.convertToPdfPoint(x,y).map(n => Math.round(n*100)/100)
      const last = line.ink.points.at(-1)
      if (last && last[0] === a && last[1] === b) continue
      // 极长的一笔压缩旧采样点，保留起点和新落笔位置。
      if (line.ink.points.length >= 50000) {
        line.ink.points = line.ink.points.filter((_,i) => i % 2 === 0)
        preview.setAttribute('points',line.ink.points.join(' '))
      }
      line.ink.points.push([a,b])
      const point = e.currentTarget.createSVGPoint()
      point.x = a
      point.y = b
      if (!preview.points.length) preview.points.appendItem(point)
      preview.points.appendItem(point)
    }
  }
  function finish(e:PointerEvent<SVGSVGElement>) {
    const line = stroke.current
    if (!line || e.pointerId !== line.pointer) return
    sample(e)
    stroke.current = undefined
    draft.current!.points.clear()
    const {ink} = line
    pen.commit({page,ink,rects:[bounds(ink)],image:inkPreview(ink,pen.color)})
  }
  function cancel(e:PointerEvent<SVGSVGElement>) {
    if (stroke.current?.pointer !== e.pointerId) return
    stroke.current = undefined
    draft.current!.points.clear()
  }
  return <svg className="ink-layer writing" viewBox={`0 0 ${view.width} ${view.height}`}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0 || stroke.current) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      stroke.current = {pointer:e.pointerId, ink:{width:pen.width,points:[],rotation:view.rotation}}
      sample(e)
    }} onPointerMove={sample} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <polyline ref={draft} stroke={pen.color} strokeWidth={pen.width} transform={`matrix(${view.transform.join(' ')})`}/>
  </svg>
}
