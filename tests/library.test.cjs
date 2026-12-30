const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Library } = require('../desktop/library')
const { newBook, exportNotes, colors } = require('../desktop/model')
function temp() {
  fs.mkdirSync('.test-data', {recursive:true})
  return fs.mkdtempSync('.test-data/notes-')
}
const id = 'a'.repeat(64)
function sample() {
  const book = newBook(id, '测试.pdf')
  const date = new Date().toISOString()
  book.notes = [{ id: 'foo', kind: 'underline', page: 2, color: colors[0], rects: [[12,45,60,21]],
    body: '**解释**\t1\n2', quote: '原文\n引用', createdAt: date, updatedAt: date }]
  return book
}
test('重启后保存坐标，主文件损坏时隔离并回退', () => {
  const dir = temp()
  const lib = new Library(dir)
  const book = sample()
  lib.save(book)
  lib.save({ ...book, page: 3 })
  const file = path.join(dir, id + '.pdfnotes.json')
  assert.equal(new Library(dir).load(id, '').book.page, 3)
  fs.writeFileSync(file, '{')
  assert.deepEqual(lib.load(id, ''), { book, recovered: true })
  assert.ok(fs.readdirSync(dir).some(f => f.includes('damaged-')))
  fs.writeFileSync(file, '{}')
  fs.writeFileSync(file + '.bak', '{}')
  assert.throws(() => lib.load(id, ''), /均不可读/)
  assert.equal(fs.readFileSync(file, 'utf8'), '{}')
})
test('全库导入可重复、区分同名文档、导入前校验整批', () => {
  const src = new Library(temp()), dest = new Library(temp())
  const book = sample()
  src.save(book)
  src.save(newBook('b'.repeat(64), sample().name))
  const raw = src.backup()
  const broken = JSON.parse(raw)
  broken.books[1].id = '../bad'
  assert.throws(() => dest.restore(JSON.stringify(broken)))
  assert.equal(JSON.parse(dest.backup()).books.length, 0)
  assert.equal(dest.restore(raw), 2)
  dest.restore(raw)
  assert.deepEqual(dest.load(id, '').book, book)
  assert.equal(dest.load(id, '').book.notes.length, 1)
  assert.equal(dest.load('b'.repeat(64), '').book.notes.length, 0)
})
test('已打开文档的超页备份不得写入，也不导入同批的其他文档', () => {
  const lib = new Library(temp())
  const book = sample()
  lib.save(book)
  const before = lib.backup()
  for (const value of [{page:390}, {bookmarks:[390]}, {notes:[{...book.notes[0],page:390}]}]) {
    const raw = JSON.stringify({version:1, books:[newBook('c'.repeat(64),'其他.pdf'), {...book,...value}]})
    assert.throws(() => lib.restore(raw, new Map([[id,389]])), /页码/)
    assert.equal(lib.backup(),before)
  }
})
test('离线导入后首次打开时，保留越界原件并恢复可用记录', () => {
  const dir = temp()
  const lib = new Library(dir)
  const book = sample()
  book.page = 390
  book.offset = 0.7
  book.bookmarks = [21,390]
  book.notes.push({...book.notes[0],id:'bad-page',page:390})
  lib.restore(JSON.stringify({version:1,books:[book]}))
  const repaired = lib.checkPages(book,389)
  assert.equal(repaired.page,1)
  assert.equal(repaired.offset,0)
  assert.deepEqual(repaired.bookmarks,[21])
  assert.deepEqual(repaired.notes,[book.notes[0]])
  assert.equal(lib.checkPages(repaired,389),undefined)
  const archived = fs.readdirSync(dir).find(name => name.includes('.damaged-'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,archived),'utf8')),book)
  assert.deepEqual(lib.load(id,'').book,repaired)
  assert.deepEqual(JSON.parse(lib.backup()).books,[repaired])
})
test('Markdown 页码、多行引用与 Anki 三列', () => {
  assert.match(exportNotes(sample(), 'md'), /第 2 页 · 下划线\n\n> 原文\n> 引用\n\n\*\*解释\*\*/)
  assert.deepEqual(exportNotes(sample(), 'tsv').trim().split('\r\n')[2].split('\t'),
    ['原文<br>引用', '**解释** 1<br>2', '2'])
})
