import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Book, validate, newBook } from './model'

export function atomicWrite(path: string, data: string) {
  writeFileSync(path + '.tmp', data, { encoding: 'utf8', flush: true })
  renameSync(path + '.tmp', path)
}
const suffix = '.pdfnotes.json'

export class Library {
  constructor(private root: string) {
    mkdirSync(root, { recursive: true })
  }

  private read(path: string, id: string) {
    return validate(JSON.parse(readFileSync(path, 'utf8')), id)
  }

  load(id: string, name: string) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('无效的文档编号')
    const path = join(this.root, id + suffix)
    const backup = path + '.bak'
    if (!existsSync(path) && !existsSync(backup)) return { book: newBook(id, name), recovered: false }
    try {
      return { book: this.read(path, id), recovered: false }
    } catch {
      let book: Book
      try {
        book = this.read(backup, id)
      } catch {
        throw new Error('笔记和备份均不可读，已保留原文件。请检查本地笔记库。')
      }
      if (existsSync(path)) renameSync(path, path + '.damaged-' + Date.now())
      atomicWrite(path, JSON.stringify(book))
      return { book, recovered: true }
    }
  }

  save(book: Book) {
    validate(book)
    const path = join(this.root, book.id + suffix)
    const data = JSON.stringify(book)
    const previous = existsSync(path) ? JSON.stringify(this.load(book.id, book.name).book) : data
    if (data === previous && existsSync(path)) return
    atomicWrite(path + '.bak', previous)
    atomicWrite(path, data)
  }

  backup() {
    const ids = new Set(readdirSync(this.root).filter(f => f.endsWith(suffix) || f.endsWith(suffix + '.bak'))
      .map(f => f.split('.')[0]))
    const books = [...ids].map(id => this.load(id, '').book)
    return JSON.stringify({ version: 1, books }, null, 2)
  }

  restore(raw: string) {
    const data = JSON.parse(raw)
    if (data?.version !== 1 || !Array.isArray(data.books)) throw new Error('请使用页笺导出的 JSON 备份')
    const books: Book[] = data.books.map((b: Book) => validate(b))
    if (new Set(books.map(b => b.id)).size !== books.length) throw new Error('备份中有重复的文档')
    const merged = books.map(incoming => {
      const local = this.load(incoming.id, incoming.name).book
      const notes = new Map(local.notes.map(n => [n.id, n]))
      for (const n of incoming.notes) {
        const old = notes.get(n.id)
        if (!old || Date.parse(n.updatedAt) > Date.parse(old.updatedAt)) notes.set(n.id, n)
      }
      const hasLocal = existsSync(join(this.root, incoming.id + suffix))
      return { ...(hasLocal ? local : incoming), notes: [...notes.values()],
        bookmarks: [...new Set([...local.bookmarks, ...incoming.bookmarks])] }
    })
    for (const b of merged) this.save(b)
    return merged.length
  }
}
