import { useLayoutEffect, useRef, useState } from 'react'
import { CloudSync, ScanText, Settings2, Sparkles, X } from 'lucide-react'
import { aiConfigured, defaultAi, type AiSettings, type AiProfile } from '../electron/aiMap'
import type { DavConfig, OcrConfig } from '../electron/model'
import './settings.css'

export type StoredAi=AiProfile | 'unreadable' | null

interface Props {
  ocr:OcrConfig
  setOcr(config:OcrConfig):void
  ai:AiSettings
  stored?:StoredAi
  setStored(value:StoredAi):void
  focusAi:boolean
  setAi(config:AiSettings):void
  dav:DavConfig
  setDav(config:DavConfig):void
  sync():Promise<number>
  close():void
}

export function Settings({ocr,setOcr,dav,setDav,ai,setAi,stored,setStored,focusAi,sync,close}:Props) {
  const keyInput=useRef<HTMLInputElement>(null)
  const [remember,setRemember]=useState(false)
  const [aiError,setAiError]=useState('')
  const configured=aiConfigured(ai)
  const save=ai.useSavedKey ? !!stored && stored!=='unreadable' && stored.model!==ai.model : remember
  async function finish(forget=false) {
    if(!forget && !save) {close();return}
    setBusy(true)
    setAiError('')
    try {
      const profile=await window.folia.aiProfile(forget ? null : ai)
      setStored(profile)
      setAi(profile ? {...profile,key:''} : defaultAi)
      setRemember(false)
      if(!forget) close()
    } catch(e) {
      setAiError(e instanceof Error ? e.message.replace(/^.*?Error:\s*/,'') : '无法更新本机 AI 配置')
    } finally {setBusy(false)}
  }
  function chooseModel(model:string) {
    if((model==='custom')!==ai.custom) setRemember(false)
    if(model==='custom') setAi({custom:true,url:'',model:'',key:''})
    else setAi({...defaultAi,model,key:ai.custom?'':ai.key})
  }
  const ref = useRef<HTMLDialogElement>(null)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const [languages,setLanguages]=useState<string[]>()
  const [error,setError]=useState('')
  useLayoutEffect(()=>{
    if (ocr.mode!=='windows') return
    let active=true
    setError('')
    window.folia.languages().then(list=>{if(active)setLanguages(list)})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[ocr.mode])
  const [lastSync,setLastSync]=useState<string>()
  useLayoutEffect(()=>{
    void window.folia.lastSync().then(setLastSync)
    const node = ref.current!
    node.showModal()
    if(focusAi) {
      keyInput.current?.focus({preventScroll:true})
      node.scrollTop=node.scrollHeight
    }
    return ()=>node.close()
  },[])
  async function run(check=false) {
    setBusy(true)
    setStatus(check?'正在检查目录…':'正在合并笔记…')
    try {
      if(check) {
        await window.folia.checkDav(dav)
        setStatus('目录可访问，未测试写入')
      } else {
        setStatus('同步完成，共 ' + await sync() + ' 份文档')
        setLastSync(await window.folia.lastSync())
      }
    }
    catch(e) {setStatus(e instanceof Error ? e.message.replace(/^.*?Error:\s*/,'') : '同步失败')}
    finally {setBusy(false)}
  }
  function update(patch:Partial<DavConfig>) {
    setStatus('')
    setDav({...dav,...patch})
  }
  return <dialog ref={ref} className="settings" aria-label="设置" onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>busy ? e.preventDefault() : close()}>
    <header><Settings2/><strong>设置</strong><div className="grow"/>
      <button title="关闭设置" disabled={busy} onClick={close}><X/></button></header>
    <section>
      <div className="service-row"><ScanText/><strong>框选文字识别</strong><div className="grow"/>
        <select aria-label="识别方式" value={ocr.mode} onChange={e=>setOcr({...ocr,mode:e.target.value as OcrConfig['mode']})}>
          <option value="off">关闭</option><option value="windows">Windows 离线 OCR</option>
          <option value="api">自定义 OCR 接口</option>
        </select>
      </div>
      {ocr.mode==='windows' && <>
        <label>识别语言<select aria-label="识别语言" value={ocr.language??''}
          onChange={e=>setOcr({...ocr,language:e.target.value})}>
          <option value="">自动（优先中文）</option>
          {languages?.map(tag=><option key={tag} value={tag}>{new Intl.DisplayNames('zh-CN',{type:'language'}).of(tag)} · {tag}</option>)}
        </select></label>
        {error?<p role="alert">{error}</p>:!languages?<p>正在读取本机语言包…</p>:
          !languages.some(tag=>/^zh(-|$)/i.test(tag))&&<p role="alert">未安装中文 OCR。请在 Windows 设置 → 时间和语言 → 语言和区域 → 中文语言选项中安装文字识别。</p>}
      </>}
      {ocr.mode==='api' ? <>
        <p>使用兼容 OCR.Space 的接口。在批注窗口点击「发送选区识别」时，仅发送框选图片和识别参数。请确认服务商可信。</p>
        <label>识别地址<input type="url" value={ocr.url} placeholder="https://…/parse/image"
          onChange={e=>setOcr({...ocr,url:e.target.value,key:''})}/></label>
        <label>API Key<input type="password" autoComplete="off" value={ocr.key} onChange={e=>setOcr({...ocr,key:e.target.value})}/></label>
      </> : <p>在 PDF 中框选图片后，可用 Windows 本机语言包识别文字，结果追加到批注，图片留在本机。</p>}
    </section>
    <section>
      <div className="service-row"><CloudSync/><strong>WebDAV 笔记同步</strong></div>
      <p>手动合并服务器和本机的全部笔记、截图、书签与进度。目录需已存在，使用 Folia-notes.json，原书和本机路径不会上传。删除批注与书签也会同步。</p>
      <fieldset disabled={busy}>
        <label>目录地址<input type="url" placeholder="https://…/dav/notes/" value={dav.url}
          onChange={e=>update({url:e.target.value,password:''})}/></label>
        <label>用户名<input autoComplete="off" value={dav.username} onChange={e=>update({username:e.target.value})}/></label>
        <label>应用密码<input type="password" autoComplete="off" value={dav.password}
          onChange={e=>update({password:e.target.value})}/></label>
      </fieldset>
      <p role="status">{status}</p>
      <div className="service-row"><small>最近同步　{lastSync?new Date(lastSync).toLocaleString('zh-CN'):'暂无'}</small><div className="grow"/>
        <button disabled={!dav.url.trim()||busy} onClick={()=>run(true)}>检测连接</button>
        <button className="primary" disabled={!dav.url.trim() || busy} onClick={()=>run()}><CloudSync/>立即同步</button>
      </div>
    </section>
    <section className="ai-settings">
      <div className="service-row"><Sparkles/><strong>AI 导图</strong><div className="grow"/>
        <small>{save && configured?'待保存':ai.useSavedKey?'已加密保存':configured?'已填写 · 仅本次会话':'未启用'}</small>
      </div>
      <p>{ai.useSavedKey?'已记住此接口的 Key，留空即可继续使用。':ai.custom?'使用 OpenAI 兼容接口。更换地址后需重新填写 Key。':'粘贴 DeepSeek API Key 即可使用，也可以自己选模型。'}</p>
      <fieldset disabled={busy || stored===undefined}>
        <label>模型<select aria-label="AI 模型" value={ai.custom?'custom':ai.model}
          onChange={e=>chooseModel(e.target.value)}>
          <option value="deepseek-flash">DeepSeek Flash（默认）</option>
          <option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
          <option value="custom">自定义接口与模型…</option>
        </select></label>
        {ai.custom && <>
          <label>接口地址<input aria-label="AI 接口地址" type="url" autoComplete="off" value={ai.url}
            placeholder="https://…/v1/chat/completions" onChange={e=>setAi({...ai,url:e.target.value,key:''})}/></label>
          <label>模型名<input autoComplete="off" placeholder="填写服务提供的模型名" value={ai.model}
            onChange={e=>setAi({...ai,model:e.target.value})}/></label>
        </>}
        <label>API Key<input ref={keyInput} aria-label="AI API Key" type="password" autoComplete="off"
          placeholder={ai.useSavedKey?'已保存，输入新 Key 可替换':ai.custom?'粘贴 API Key':'粘贴 DeepSeek API Key'} value={ai.key}
          onChange={e=>setAi({...ai,key:e.target.value.trim()})}/></label>
        <div className="service-row ai-remember">
          {ai.useSavedKey ? <small>仅当前 Windows 用户可用</small> :
            <label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
              在此电脑记住 API Key</label>}
          <div className="grow"/>
          {stored ? <button onClick={()=>finish(true)}>忘记 Key</button> : <small>Windows 加密保存</small>}
        </div>
        {stored==='unreadable' && <p role="alert">无法读取本机 AI 配置，请重新填写或忘记 Key。</p>}
        {stored && !ai.useSavedKey && remember && <p>保存后将替换之前记住的接口、模型和 Key。</p>}
        {aiError && <p role="alert">{aiError}</p>}
        <div className="service-row">
          <small>确认生成后才会发送章节标题和正文。</small><div className="grow"/>
          <button className="primary" disabled={!configured||busy} onClick={()=>finish()}>{save?'保存并完成':'完成配置'}</button>
        </div>
      </fieldset>
    </section>
    <footer>仅主动保存的 AI 配置会在重启后恢复。退出后 OCR 关闭，OCR 和 WebDAV 凭据清空。</footer>
  </dialog>
}
