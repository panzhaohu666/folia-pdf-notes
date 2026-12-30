import { useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, LibraryBig, Search, X } from 'lucide-react'
import type { ShelfItem } from '../electron/model'
import type { DocumentView } from './pdf'

export async function pdfCover(doc:DocumentView) {
  const page = doc.pages[0]
  const size = page.getViewport({scale:1})
  const viewport = page.getViewport({scale:Math.min(320 / size.width,440 / size.height)})
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({canvas,viewport}).promise
  return canvas.toDataURL('image/jpeg',.82)
}

interface Props {
  items: ShelfItem[]
  choose(id:string):void
  close():void
}
export function Shelf({items,choose,close}:Props) {
  const [filter,setFilter] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  },[])
  const visible = items.filter(b=>b.name.toLowerCase().includes(filter.trim().toLowerCase()))
  return <dialog ref={dialog} className="shelf" onCancel={close} aria-label="我的书库">
    <header><LibraryBig/><strong>我的书库</strong><small>{items.length} 份文档</small><div className="grow"/>
      <label className="search-box"><Search/><input placeholder="查找书名" value={filter}
        onChange={e=>setFilter(e.target.value)}/></label>
      <button className="shelf-close" title="关闭书库" onClick={close}><X/></button>
    </header>
    <div className="shelf-scroll">
      <h2>{filter ? '搜索结果' : '最近阅读'}</h2>
      {!visible.length && <div className="hint"><BookOpen/>
        {filter ? '未找到匹配的文档' : '打开本机 PDF 或 EPUB 后，书籍会自动出现在这里。'}</div>}
      <div className="shelf-grid">
        {visible.map(b=>{
          const epub = /\.epub$/i.test(b.name)
          const progress = Math.min(100,Math.round(100 * (b.page-1+b.offset)/b.total))
          const title = b.name.replace(/\.(pdf|epub)$/i,'')
          return <button key={b.id} className="shelf-item" onClick={()=>choose(b.id)}
            title={b.missing ? '原文件已移动，请从新位置打开' : b.name} disabled={b.missing}>
            <div className="shelf-cover">{b.cover ? <img src={b.cover} alt=""/> : <span>{title}</span>}
              <b>{epub ? 'EPUB' : 'PDF'}</b></div>
            <strong>{title}</strong>
            <small>{b.missing ? '请用 Ctrl+O 重新关联原书' : b.page+' / '+b.total+(epub ? ' 节' : ' 页')+' · '+b.count+' 条批注'}</small>
            <div className="shelf-progress"><progress value={progress} max={100}/>{progress}%</div>
            <time>{new Date(b.opened).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})}</time>
          </button>
        })}
      </div>
    </div>
  </dialog>
}
