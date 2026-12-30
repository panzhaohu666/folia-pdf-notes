const { test } = require('node:test')
const assert = require('node:assert/strict')
const { newBook, colors } = require('../desktop/model')
const { outlineTree, exportOutline } = require('../desktop/outline')

const chapters = [
  {page:2, title:'A & B', depth:0}, {page:3, title:'小节', depth:1},
  {page:5, title:'A & B', depth:0}
]
function sample() {
  const book = newBook('f'.repeat(64), '笔记 <一>.pdf')
  book.notes = [5,1,3,2,2].map((page,i) => ({
    id:String(i), kind:'highlight', color:colors[i], page, rects:[[10, i * 10, 20, 8]],
    quote:'原文 "1"\n<标签>', body:'&</title><script>测试\u0000',
    createdAt:'2026-01-01T00:00:00Z', updatedAt:'2026-01-01T00:00:00Z'
  }))
  return book
}

test('导图和导出按页排序，保留前言并区分同名章节', () => {
  const book = sample()
  const root = outlineTree(book, chapters)
  assert.equal(root.count, 5)
  assert.deepEqual(root.children.map(b => b.title), ['第 1 页','A & B','A & B'])
  assert.deepEqual(root.children.map(b => b.count), [1,3,1])
  const pages = root.children[1].children
  assert.deepEqual(pages.map(b => b.title), ['第 2 页','第 3 页'])
  assert.deepEqual(pages[0].children.map(b => b.note.id), ['4','3'])
  assert.equal(book.notes[0].page, 5)
  assert.equal(outlineTree(book, []).children.length, 4)
})

test('OPML 文本、换行及属性转义，保留批注原文及说明', () => {
  const book = sample()
  const opml = exportOutline(book, chapters, 'opml')
  assert.match(opml, /<opml version="2.0">/)
  assert.match(opml, /<title>笔记 &lt;一&gt;.pdf<\/title>/)
  assert.match(opml, /<outline text="A &amp; B"/)
  assert.match(opml, /原文 &quot;1&quot;&#10;&lt;标签&gt;/)
  assert.match(opml, /&amp;&lt;\/title&gt;&lt;script&gt;测试/)
  assert.doesNotMatch(opml, /<script>|\u0000/)
  assert.equal(opml.match(/ _note="/g).length, 5)
})

test('离线 HTML 内嵌图片，保留颜色、页码和引用，禁用外部请求', () => {
  const book = sample()
  book.notes[0].kind = 'box'
  book.notes[0].image = 'data:image/png;base64,AA=='
  const html = exportOutline(book, chapters, 'html')
  assert.match(html, /default-src 'none'/)
  assert.match(html, /<img src="data:image\/png;base64,AA=="/)
  assert.ok(html.includes(book.notes[0].color))
  assert.match(html, /第 5 页/)
  assert.match(html, /&lt;标签&gt;/)
  assert.doesNotMatch(html, /<script>|\u0000/)
  assert.equal(html.match(/<article/g).length, 5)
  book.notes = []
  assert.match(exportOutline(book, [], 'html'), /还没有批注/)
})
