import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw, Settings2, Sparkles, Trash2 } from 'lucide-react'
import type { AiChapter, AiConfig, AiNode } from '../electron/aiMap'
import type { DocumentView } from './pdf'
import type { EpubDocument } from './Epub'
import './ai-map.css'

export interface AiMapProps {
  id:string
  doc:DocumentView|EpubDocument
  config:AiConfig
  settings():void
  jumpPage(page:number):void
}
type Progress={label:string; done:number; total:number}

function message(e:unknown) {
  return e instanceof Error ? e.message.replace(/^.*?Error:\s*/,'') : '无法处理 AI 导图'
}

export function AiMap({id,doc,config,settings,jumpPage}:AiMapProps) {
  const [map,setMap]=useState<AiChapter[]|null>()
  const [progress,setProgress]=useState<Progress>()
  const [status,setStatus]=useState('')
  const [broken,setBroken]=useState(false)
  const [deleting,setDeleting]=useState(false)
  const job=useRef<AbortController>(undefined)
  const configured=!!(config.url.trim() && config.model.trim() && config.key.trim())
  useEffect(()=>{
    let active=true
    window.folia.aiMap(id).then(data=>{if(active) setMap(data)}).catch(e=>{
      if(active) {setBroken(true);setStatus(message(e));setMap(null)}
    })
    return ()=>{
      active=false
      job.current?.abort()
    }
  },[id])

  async function generate() {
    if(job.current) return
    if(!configured) {settings();return}
    const controller=new AbortController()
    job.current=controller
    window.folia.aiActivity(id,true)
    const {signal}=controller
    setStatus('')
    const pages:string[]=[]
    try {
      for(const page of doc.pages) {
        signal.throwIfAborted()
        setProgress({label:'正在本机提取正文',done:pages.length,total:doc.pages.length})
        if(doc.kind==='epub') pages.push(await doc.text(page.pageNumber))
        else {
          const {items}=await doc.pages[page.pageNumber-1].getTextContent()
          pages.push(items.map(i=>'str' in i ? i.str+(i.hasEOL?'\n':'') : '').join(''))
        }
        if(pages.length%10===0) await new Promise(resolve=>setTimeout(resolve,0))
      }
      signal.throwIfAborted()
      setProgress({label:'等待发送确认',done:0,total:0})
      signal.addEventListener('abort',()=>{void window.folia.cancelAi(id)},{once:true})
      const chapters=doc.kind==='epub' && !doc.hasToc ? [] : doc.chapters
      const result=await window.folia.generateAi(id,config,pages,chapters,(done,total)=>{
        if(!signal.aborted) setProgress({label:'正在生成 · 批次',done,total})
      })
      if(result) {
        setMap(result)
        setBroken(false)
      } else setStatus('已取消生成')
    } catch(e) {
      setStatus(signal.aborted?'已取消生成':message(e))
    } finally {
      window.folia.aiActivity(id,false)
      job.current=undefined
      setProgress(undefined)
    }
  }
  async function remove() {
    try {
      await window.folia.aiMap(id,true)
      setMap(null)
      setBroken(false)
      setStatus('')
    } catch(e) {setStatus(message(e))}
    finally {setDeleting(false)}
  }
  function node(item:AiNode) {
    return <button className="ai-node" disabled={!!progress} onClick={()=>jumpPage(item.page)}>
      <span>{item.title}</span><small>第 {item.page} {doc.kind==='epub'?'节':'页'} <ArrowUpRight/></small>
    </button>
  }
  return <section className="ai-map" aria-label="AI 导图">
    <div className="ai-actions">
      {map && <strong><Sparkles/>AI 生成，请核对</strong>}
      <div className="grow"/>
      {deleting ? <>
        <span>只删除本书的 AI 导图？</span>
        <button onClick={()=>setDeleting(false)}>取消</button>
        <button className="primary" onClick={remove}>确认删除</button>
      </> : !progress && <>
        <button onClick={settings}><Settings2/>配置 AI 导图</button>
        {(map||broken) && <>
          <button onClick={()=>setDeleting(true)}><Trash2/>删除导图</button>
          <button className="primary" onClick={generate}><RefreshCw/>重新生成</button>
        </>}
      </>}
    </div>
    {progress && <div className="ai-progress" role="status">
      {progress.label}
      {progress.total>0 && <>{progress.done} / {progress.total}<progress value={progress.done} max={progress.total}/></>}
      <button onClick={()=>job.current?.abort()}>取消生成</button>
    </div>}
    {status && <div className="ai-status" role="status">{status}</div>}
    {map===undefined ? <div className="ai-status">正在读取本机导图…</div> : !map ?
      <div className="ai-empty">
        <Sparkles/><h2>从正文生成章节导图</h2>
        <p>按顶层目录整理要点。没有目录时，每 10 页分为一组。<br/>
          跳过没有文字的页面，不使用 OCR，也不会添加批注。</p>
        <p>{configured?'发送前可核对接口地址和正文数量。':'在「配置 AI 导图」中粘贴 DeepSeek API Key，或选择自定义接口。'}</p>
        {!progress && !deleting && !broken &&
          <button className="primary" onClick={generate}><Sparkles/>生成 AI 导图</button>}
      </div> :
      <div className="ai-scroll">
        <div className="ai-tree">
          {map.map(c=><div className="ai-chapter" key={c.page}>
            {node(c)}
            <ul>{c.points.map((p,i)=><li key={i}>
              {node(p)}
              {!!p.children.length && <ul>{p.children.map((sub,j)=><li key={j}>{node(sub)}</li>)}</ul>}
            </li>)}</ul>
          </div>)}
        </div>
      </div>}
  </section>
}
