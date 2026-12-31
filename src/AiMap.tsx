import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, RefreshCw, Settings2, Sparkles, Trash2 } from 'lucide-react'
import { MapZoom } from './MapZoom'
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

function AiCanvas({tools,children}:{tools:HTMLDivElement|null; children:ReactNode}) {
  const area=useRef<HTMLDivElement>(null)
  const tree=useRef<HTMLDivElement>(null)
  const drag=useRef<{pointer:number; x:number; y:number}>(undefined)
  const [view,setView]=useState({width:0,height:0,scale:1,x:0,y:0})
  const {width,height,scale}=view

  // 在树的四边留半个视口用于平移。滚动距离就是视口中心在缩放后树中的坐标。
  useLayoutEffect(()=>{
    const el=area.current!, content=tree.current!
    function measure() {
      const width=content.offsetWidth, height=content.offsetHeight
      const {scrollLeft,scrollTop,clientHeight}=el
      setView(v=>v.width===width && v.height===height ? v : {
        width,height,scale:v.scale,
        x:v.width ? scrollLeft*width/v.width : width/2,
        y:v.height ? scrollTop*height/v.height : Math.min(height,clientHeight)/2
      })
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(content)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{area.current!.scrollTo(view.x,view.y)},[view])

  function fitScale() {
    const el=area.current!
    return Math.min(1,(el.clientWidth-48)/width,(el.clientHeight-48)/height)
  }
  function zoom(value:number,dx=0,dy=0) {
    const el=area.current!
    const next=Math.min(2.5,Math.max(Math.min(.2,fitScale()),value))
    if(next===scale) return
    setView({width,height,scale:next,x:(el.scrollLeft+dx)*next/scale-dx,y:(el.scrollTop+dy)*next/scale-dy})
  }
  function fit() {
    const next=fitScale()
    setView({width,height,scale:next,x:width*next/2,y:height*next/2})
  }
  useLayoutEffect(()=>{
    const el=area.current!
    function wheel(e:WheelEvent) {
      if(!e.deltaY) return
      e.preventDefault()
      const r=el.getBoundingClientRect()
      zoom(scale*(e.deltaY>0 ? .9 : 1/.9),e.clientX-r.left-el.clientWidth/2,e.clientY-r.top-el.clientHeight/2)
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[scale,width,height])

  function begin(e:PointerEvent<HTMLDivElement>) {
    const el=e.currentTarget
    if(e.button!==0 || drag.current || (e.target as Element).closest('button')) return
    if(e.clientX>=el.getBoundingClientRect().left+el.clientWidth) return
    drag.current={pointer:e.pointerId,x:e.clientX+el.scrollLeft,y:e.clientY+el.scrollTop}
    el.setPointerCapture(e.pointerId)
  }
  function move(e:PointerEvent<HTMLDivElement>) {
    const d=drag.current
    if(d?.pointer===e.pointerId) e.currentTarget.scrollTo(d.x-e.clientX,d.y-e.clientY)
  }
  function end(e:PointerEvent<HTMLDivElement>) {
    if(drag.current?.pointer===e.pointerId) drag.current=undefined
  }
  return <>
    {tools && createPortal(<>
      <span>拖动空白处平移 · 滚轮缩放</span>
      <MapZoom scale={scale} zoom={zoom} fit={fit}/>
    </>,tools)}
    <div className="ai-scroll" ref={area} onPointerDown={begin} onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <div className="ai-plane" style={{width:`calc(100% + ${width*scale}px)`,height:`calc(100% + ${height*scale}px)`}}>
        <div className="ai-tree" ref={tree} style={{transform:`scale(${scale})`}}>{children}</div>
      </div>
    </div>
  </>
}

export function AiMap({id,doc,config,settings,jumpPage,tools}:AiMapProps & {tools:HTMLDivElement|null}) {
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
      <AiCanvas tools={tools}>
        {map.map(c=><div className="ai-chapter" key={c.page}>
          {node(c)}
          <ul>{c.points.map((p,i)=><li key={i}>
            {node(p)}
            {!!p.children.length && <ul>{p.children.map((sub,j)=><li key={j}>{node(sub)}</li>)}</ul>}
          </li>)}</ul>
        </div>)}
      </AiCanvas>}
  </section>
}
