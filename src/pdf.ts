import { PasswordResponses, getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Rect } from '../electron/model'

GlobalWorkerOptions.workerSrc = worker
export interface Chapter { title: string; page: number; depth: number }
export interface DocumentView { kind: 'pdf'; pdf: PDFDocumentProxy; pages: PDFPageProxy[]; chapters: Chapter[] }
export interface Hit { page: number; query: string; index: number; snippet: string; ocr?:boolean }
export interface Location { page: number; offset?: number; rect?: Rect; hit?: Hit; anchor?: [number, number] }

export async function loadPdf(data: Uint8Array, ask:(wrong:boolean)=>Promise<string|null>): Promise<DocumentView> {
  const resources = new URL('./pdfjs/', document.baseURI).href
  const task = getDocument({
    data, cMapUrl: resources + 'cmaps/', standardFontDataUrl: resources + 'standard_fonts/',
    wasmUrl: resources + 'wasm/', useWorkerFetch: true, cMapPacked: true
  })
  task.onPassword = (reply:(value:string|Error)=>void, reason:number) => {
    void ask(reason === PasswordResponses.INCORRECT_PASSWORD).then(value=>{
      reply(value === null ? new DOMException('已取消打开文档','AbortError') : value)
    })
  }
  try {
    const pdf = await task.promise
    // 只获取各页尺寸和旋转信息。位图与文本层由可视区域按需创建。
    const pages: PDFPageProxy[] = []
    for (let p = 1; p <= pdf.numPages; p += 32) {
      pages.push(...await Promise.all(Array.from({length: Math.min(32, pdf.numPages - p + 1)},
        (_, i) => pdf.getPage(p + i))))
    }
    const chapters: Chapter[] = []
    type Outline = Awaited<ReturnType<typeof pdf.getOutline>>
    async function walk(items: Outline, depth = 0) {
      for (const item of items) {
        try {
          const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
          if (dest?.length) {
            const index = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0])
            if (pages[index]) chapters.push({ title: item.title, page: index + 1, depth })
          }
        } catch (error) { console.warn('无效的目录目标', item.title, error) }
        await walk(item.items ?? [], depth + 1)
      }
    }
    try { await walk(await pdf.getOutline() ?? []) }
    catch (error) { console.warn('目录不可用', error) }
    return { kind:'pdf', pdf, pages, chapters }
  } catch (error) {
    await task.destroy()
    throw error
  }
}

export const plain = (s: string) => s.replace(/\s/g, '').toLowerCase()

export function findHits(text: string, query: string, page: number) {
  const hits: Hit[] = []
  if (!query) return hits
  for (let i = text.indexOf(query); i >= 0; i = text.indexOf(query, i + query.length)) {
    hits.push({ page, index: i, query, snippet: text.slice(Math.max(0, i - 14), i + query.length + 21) })
  }
  return hits
}

// 索引和文字层使用同一去空白规则。匹配可以横跨多个 PDF 文字片段。
export function rangeForHit(divs: HTMLElement[], hit: Hit) {
  const range = document.createRange()
  let at = 0
  for (const div of divs) {
    const node = div.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE) continue
    const text = node.textContent ?? ''
    for (let i = 0; i < text.length; i++) {
      const length = plain(text[i]).length
      if (!length) continue
      if (at === hit.index) range.setStart(node, i)
      at += length
      if (at === hit.index + hit.query.length) {
        range.setEnd(node, i + 1)
        return range
      }
    }
  }
  return null
}
export function rectangles(range: Range, bounds: DOMRect, page: PDFPageProxy, scale: number) {
  const view = page.getViewport({ scale })
  const rects: Rect[] = []
  for (const r of range.getClientRects()) {
    const x = Math.max(0, r.left - bounds.left), y = Math.max(0, r.top - bounds.top)
    const end = Math.min(bounds.width, r.right - bounds.left), bottom = Math.min(bounds.height, r.bottom - bounds.top)
    if (end - x < 0.5 || bottom - y < 1) continue
    const a = view.convertToPdfPoint(x, y), b = view.convertToPdfPoint(end, bottom)
    const rect: Rect = [a[0], a[1], b[0], b[1]]
    if (!rects.at(-1)?.every((n, i) => Math.abs(n - rect[i]) < 0.2)) rects.push(rect)
  }
  return rects
}
