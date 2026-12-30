import { pageRange, labels, ordered, type Book, type Note } from './model'

export interface Chapter { title: string; page: number; depth: number }
export interface Branch {
  id: string
  kind: 'book' | 'chapter' | 'page' | 'note'
  title: string
  count: number
  children: Branch[]
  note?: Note
}

// 与批注栏一样按顶层目录分组，目录前的批注和没有目录的书按页分组。
export function outlineTree(book: Book, chapters: Chapter[]) {
  const root: Branch = {id:'root', kind:'book', title:book.name, count:book.notes.length, children:[]}
  const sections = chapters.filter(c => c.depth === 0).sort((a,b) => a.page - b.page)
  const unit = /\.epub$/i.test(book.name) ? '节' : '页'
  let section = 0, parent = root, page: Branch | undefined
  for (const note of ordered(book.notes)) {
    if (sections[section]?.page <= note.page) {
      while (sections[section + 1]?.page <= note.page) section++
      const chapter = sections[section++]
      parent = {id:'c'+chapter.page, kind:'chapter', title:chapter.title, count:0, children:[]}
      root.children.push(parent)
    }
    if (parent !== root) parent.count++
    if (page?.id !== 'p'+note.page) {
      page = {id:'p'+note.page, kind:'page', title:`第 ${note.page} ${unit}`, count:0, children:[]}
      parent.children.push(page)
    }
    page.count++
    page.children.push({
      id:'n'+note.id, kind:'note', title:note.body.trim() || note.quote || labels[note.kind],
      count:1, children:[], note
    })
  }
  return root
}

// 部分 PDF 文字层含控制符，XML 1.0 即使转为字符引用也不接受这些字符。
const escape = (s: string) => s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'","&apos;")
const attr = (s: string) => escape(s).replace(/\r\n?|\n/g,'&#10;').replaceAll('\t','&#9;')

function opmlNode(branch: Branch): string {
  const tag = `<outline text="${attr(branch.title)}"`
  const n = branch.note
  if (n) {
    const details = [n.segments && pageRange(n), labels[n.kind], n.quote, n.body].filter(Boolean).join('\n')
    return `${tag} _note="${attr(details)}" color="${n.color}"/>`
  }
  return `${tag}>\n${branch.children.map(opmlNode).join('\n')}\n</outline>`
}

function htmlNode(branch: Branch): string {
  const n = branch.note
  if (n) {
    const image = n.image ? `<img src="${escape(n.image)}" alt="${escape(labels[n.kind])}">` : ''
    return `<article style="border-color:${n.color}">
<small>${n.segments ? pageRange(n)+' · ' : ''}${labels[n.kind]} · ${escape(n.updatedAt.slice(0,10))}</small>
<blockquote>${escape(n.quote)}</blockquote>${image}
${n.body ? `<p>${escape(n.body)}</p>` : ''}</article>`
  }
  const tag = branch.kind === 'chapter' ? 'h2' : 'h3'
  return `<section id="${branch.id}"><${tag}>${escape(branch.title)} <small>${branch.count} 条</small></${tag}>
${branch.children.map(htmlNode).join('\n')}</section>`
}

export function exportOutline(book: Book, chapters: Chapter[], format: 'html' | 'opml') {
  const root = outlineTree(book, chapters)
  const title = escape(root.title)
  if (format === 'opml') return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
<head><title>${title}</title></head>
<body>
${opmlNode(root)}
</body>
</opml>\n`
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>
body{max-width:760px;margin:auto;padding:36px 5vw 60px;font:16px/1.75 "Segoe UI","Microsoft YaHei UI",sans-serif;color:#203b40;background:#f5f8f7;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.45}h1{font-size:28px}h2{margin-top:40px;border-top:1px solid #cfdfdb;padding-top:22px}
nav{display:flex;gap:6px 12px;flex-wrap:wrap}a{color:#107963}small{color:#556c70;font-size:13px;font-weight:400}
article{background:white;margin:14px 0;padding:18px 24px;border-radius:8px;border-left:5px solid;break-inside:avoid}
blockquote,p{margin:10px 0 0;white-space:pre-wrap}blockquote{color:#496166}img{max-width:100%;display:block;margin:14px auto 0}
@media print{nav,footer{display:none}body{background:white}article{border-radius:0}}
</style></head>
<body id="top"><small>页笺 Folia · ${root.count} 条批注</small><h1>${title}</h1>
<nav>${root.children.map(b => `<a href="#${b.id}">${escape(b.title)}</a>`).join('\n')}</nav>
${root.children.map(htmlNode).join('\n') || '<p>还没有批注</p>'}
<footer><a href="#top">返回顶部</a></footer></body></html>\n`
}
