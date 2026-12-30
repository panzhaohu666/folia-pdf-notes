const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Shelf } = require('../desktop/shelf')
const { Library } = require('../desktop/library')
const { newBook, validate, colors } = require('../desktop/model')

test('书库封面、进度与批注计数跨进程保存，整库备份不含路径或封面', () => {
  fs.mkdirSync('.test-data',{recursive:true})
  const root = fs.mkdtempSync('.test-data/shelf-')
  const book = newBook('a'.repeat(64),'海岸.epub')
  const file = path.resolve(root,book.name)
  const cover = 'data:image/jpeg;base64,AA=='
  const shelf = new Shelf(root)
  shelf.register(book,file,3,cover)
  const time = new Date().toISOString()
  book.page = 2
  book.offset = .6
  book.notes.push({id:'a',kind:'note',page:2,anchor:[0,4],rects:[[0,0,4,0]],
    color:colors[1],quote:'记录风向',body:'测试',createdAt:time,updatedAt:time})
  shelf.track(book)
  const reopened = new Shelf(root)
  const [item] = reopened.list()
  assert.equal(item.cover,cover)
  assert.deepEqual([item.page,item.offset,item.count,item.total],[2,.6,1,3])
  assert.equal(item.missing,true)
  assert.equal(reopened.path(book.id),file)
  assert.equal(item.path,undefined)
  const library = new Library(path.join(root,'notes'))
  library.save(book)
  assert.deepEqual(JSON.parse(library.backup()).books,[book])
  book.notes[0].anchor = [2,1]
  assert.throws(()=>validate(book),/格式/)
})
