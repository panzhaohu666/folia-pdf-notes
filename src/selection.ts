import type { Segment } from '../electron/model'
import type { SelectionInfo } from './Reader'

// Range 的边界按文档顺序排列，即使用户从末页向前拖动也得到相同的片段。
export function selectedParts(root:HTMLElement, selector:string,
  locate:(node:HTMLElement, range:Range, page:number)=>Segment):SelectionInfo|undefined {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const segments:Segment[] = [], quotes:string[] = []
  let rect:DOMRect|undefined
  for (const layer of root.querySelectorAll<HTMLElement>(selector)) {
    if (!range.intersectsNode(layer)) continue
    const part = new Range()
    part.selectNodeContents(layer)
    if (layer.contains(range.startContainer)) part.setStart(range.startContainer,range.startOffset)
    if (layer.contains(range.endContainer)) part.setEnd(range.endContainer,range.endOffset)
    const text = part.toString().trim()
    if (!text) continue
    const page = Number(layer.closest<HTMLElement>('[data-page]')?.dataset.page)
    const segment = locate(layer,part,page)
    if (!segment.rects.length) continue
    segments.push(segment)
    quotes.push(text)
    const boxes=part.getClientRects()
    rect=boxes[boxes.length-1] ?? rect
  }
  if (!segments.length || !rect) return
  return {...segments[0],segments:segments.length>1 ? segments : undefined,quote:quotes.join('\n'),
    x:rect.left+rect.width/2,y:rect.top}
}

export function epubSegment(layer:HTMLElement, range:Range, page:number):Segment {
  const before = document.createRange()
  before.selectNodeContents(layer)
  before.setEnd(range.startContainer,range.startOffset)
  const raw = range.toString(), quote = raw.trim()
  const from = before.toString().length + raw.indexOf(quote), to = from+quote.length
  return {page,anchor:[from,to],rects:[[from,0,to,0]]}
}
