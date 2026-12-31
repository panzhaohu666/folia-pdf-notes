import type { AiChapter, AiProfile, AiSettings } from './aiMap'

export const colors = ['#FFCF52', '#5BD6AD', '#79B6FF', '#B7A0FA', '#FF8E91'] as const
export type Color = typeof colors[number]
export const labels = {
  highlight: '高亮', underline: '下划线', strike: '删除线', wave: '波浪线',
  box: '框选', note: '文字批注', ink: '手写',
}
export type Kind = keyof typeof labels
export type Rect = [number, number, number, number]
export interface Segment {
  page:number
  rects:Rect[]
  anchor?:[number,number]
}
export interface Note {
  segments?: Segment[]
  id: string
  kind: Kind
  page: number
  rects: Rect[]
  quote: string
  body: string
  color: Color
  createdAt: string
  updatedAt: string
  image?: string
  anchor?: [number, number]
  ink?: { points:[number,number][]; width:number; rotation?:number }
}
export interface Book {
  version: 1
  id: string
  name: string
  page: number
  offset: number
  progressAt?: string
  deletedNotes?: Record<string,string>
  bookmarkChanges?: Record<string,{at:string; deleted:boolean}>
  zoom: number
  bookmarks: number[]
  notes: Note[]
}
export type Theme = 'light' | 'dark'
export type Format = 'md' | 'tsv' | 'json' | 'opml' | 'html'
export type Slot = 0 | 1
export interface ShelfItem {
  id: string
  name: string
  total: number
  page: number
  offset: number
  opened: number
  count: number
  cover?: string
  missing?: boolean
}
export type Layouts = Record<string,Record<string,{x:number;y:number}>>
export interface MergeResult { count: number; books: Book[]; layouts?:Layouts }
export interface DavConfig { url:string; username:string; password:string }
export interface OcrConfig { mode:'off'|'windows'|'api'; url:string; key:string; language?:string }
export interface Opened { book: Book; data: Uint8Array; recovered: boolean }
export type OcrIndex=Record<number,string>
export interface Bridge {
  theme(): Promise<Theme>
  setTheme(value: Theme): Promise<void>
  open(slot: Slot, mode: 'choose' | 'last' | 'recent', id?: string): Promise<Opened | null>
  dropped(slot: Slot, file: File): Promise<Opened>
  activate(slot: Slot, id: string, total: number, cover?: string): Promise<Book | undefined>
  release(slot: Slot): Promise<void>
  shelf(): Promise<ShelfItem[]>
  save(slot: Slot, book: Book): Promise<void>
  saveOnExit(slot: Slot, book: Book): boolean
  exportFile(slot: Slot, format: Format, chapters: import('./outline').Chapter[], layouts?:Layouts): Promise<boolean>
  confirmPdf(): Promise<boolean>
  savePdf(slot:Slot, id:string, bytes:Uint8Array):Promise<boolean>
  importFile(): Promise<MergeResult | null>
  sync(config:DavConfig): Promise<MergeResult>
  checkDav(config:DavConfig):Promise<void>
  lastSync():Promise<string|undefined>
  languages():Promise<string[]>
  aiMap(id:string,remove?:boolean):Promise<AiChapter[]|null>
  aiProfile(config?:AiSettings|null):Promise<AiProfile|null>
  generateAi(id:string,config:AiSettings,pages:string[],chapters:import('./outline').Chapter[],
    progress:(done:number,total:number)=>void):Promise<AiChapter[]|null>
  aiActivity(id:string,running:boolean):void
  confirmLeaveAi(id:string):boolean
  cancelAi(id:string):Promise<void>
  ocrIndex(id:string,data?:OcrIndex|null):Promise<OcrIndex>
  recognize(config:OcrConfig,image:string): Promise<string>
}
export function newBook(id: string, name: string): Book {
  return { version: 1, id, name, page: 1, offset: 0, zoom: 1, bookmarks: [], notes: [] }
}

const pageNumber = (n: number) => Number.isSafeInteger(n) && n > 0
const validTime = (t: string) => typeof t === 'string' && Number.isFinite(Date.parse(t))
function validInk(ink:Note['ink']) {
  return ink && Number.isFinite(ink.width) && ink.width > 0 && ink.width <= 40 &&
    (ink.rotation === undefined || [0,90,180,270].includes(ink.rotation)) &&
    Array.isArray(ink.points) && ink.points.length > 0 && ink.points.length <= 50000 &&
    ink.points.every(p=>Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
}
export function lastPage(n: Note) { return n.segments?.at(-1)?.page ?? n.page }
export function pageRange(n:Note) {
  return n.segments ? n.page+'-'+lastPage(n) : String(n.page)
}
export function notesAt(notes:Note[], page:number) {
  return notes.flatMap(n=>{
    if (n.page === page) return [n]
    const part = n.segments?.find(p=>p.page===page)
    return part ? [{...n,...part}] : []
  })
}
function validPart(p:Segment) {
  return p && pageNumber(p.page) && Array.isArray(p.rects) && p.rects.length > 0 &&
    p.rects.every(r=>Array.isArray(r) && r.length===4 && r.every(Number.isFinite)) &&
    (p.anchor === undefined || (Array.isArray(p.anchor) && p.anchor.length===2 &&
      p.anchor.every(Number.isSafeInteger) && p.anchor[0]>=0 && p.anchor[1]>p.anchor[0]))
}
function validNote(n: Note) {
  return n && typeof n.id === 'string' && /^[\w-]{1,100}$/.test(n.id) &&
    typeof n.kind === 'string' && Object.hasOwn(labels, n.kind) && pageNumber(n.page) &&
    (n.kind === 'ink' ? validInk(n.ink) : n.ink === undefined) &&
    validPart(n) && (n.segments === undefined || (Array.isArray(n.segments) &&
      n.kind !== 'ink' && n.kind !== 'box' && n.segments.length >= 2 &&
      n.segments.every((part,i,list)=>validPart(part) && !!part.anchor === !!n.anchor &&
        (i===0 ? part.page===n.page && JSON.stringify(part.rects)===JSON.stringify(n.rects) &&
          JSON.stringify(part.anchor)===JSON.stringify(n.anchor) : part.page>list[i-1].page)))) &&
    typeof n.quote === 'string' && typeof n.body === 'string' && colors.includes(n.color) &&
    validTime(n.createdAt) && validTime(n.updatedAt) &&
    (n.image === undefined || (typeof n.image === 'string' &&
      /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(n.image)))
}
function validChanges(book:Book) {
  const {deletedNotes:d,bookmarkChanges:b}=book
  return (d===undefined || (d && typeof d==='object' && !Array.isArray(d) &&
    Object.entries(d).every(([id,time])=>/^[\w-]{1,100}$/.test(id)&&validTime(time)))) &&
    (b===undefined || (b && typeof b==='object' && !Array.isArray(b) &&
    Object.entries(b).every(([p,v])=>String(Number(p))===p && pageNumber(Number(p)) && v &&
      validTime(v.at) && typeof v.deleted==='boolean')))
}
export function validate(book: Book, id?: string): Book {
  if (!book || book.version !== 1 || typeof book.id !== 'string' || !/^[a-f0-9]{64}$/.test(book.id) ||
    (id && id !== book.id) || typeof book.name !== 'string' || !pageNumber(book.page) ||
    (book.progressAt !== undefined && !validTime(book.progressAt)) || !validChanges(book) ||
    !Number.isFinite(book.offset) || book.offset < 0 || book.offset > 1 ||
    !Number.isFinite(book.zoom) || book.zoom < 0.4 || book.zoom > 4 ||
    !Array.isArray(book.bookmarks) || !book.bookmarks.every(pageNumber) ||
    !Array.isArray(book.notes) || !book.notes.every(validNote) ||
    new Set(book.notes.map(n => n.id)).size !== book.notes.length) {
    throw new Error('笔记格式不正确，已停止写入')
  }
  return book
}
export function ordered(notes: Note[]) {
  return [...notes].sort((a, b) => a.page - b.page ||
    (a.anchor && b.anchor ? a.anchor[0] - b.anchor[0] : 0) ||
    Math.max(b.rects[0][1], b.rects[0][3]) - Math.max(a.rects[0][1], a.rects[0][3]) ||
    a.rects[0][0] - b.rects[0][0])
}

const htmlText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replace(/\t/g, ' ').replace(/\r\n?|\n/g, '<br>')
export function exportNotes(book: Book, format: 'md' | 'tsv') {
  const notes = ordered(book.notes)
  if (format === 'tsv') {
    return ['#separator:tab', '#html:true', ...notes.map(n => {
      const image = n.image ? `<br><img src="${n.image}">` : ''
      return `${htmlText(n.quote || labels[n.kind])}${image}\t${htmlText(n.body || labels[n.kind])}\t${pageRange(n)}`
    })].join('\r\n') + '\r\n'
  }
  return '# ' + book.name + '\n\n' + notes.map(n => {
    const quote = n.quote.replace(/\r?\n/g, '\n> ')
    const image = n.image ? `\n\n![第 ${pageRange(n)} 页摘录](${n.image})` : ''
    return `## 第 ${pageRange(n)} 页 · ${labels[n.kind]}\n\n> ${quote}${image}\n\n${n.body}\n`
  }).join('\n')
}
