import { useLayoutEffect, useRef, useState } from 'react'
import { CloudSync, ScanText, Settings2, X } from 'lucide-react'
import type { DavConfig, OcrConfig } from '../electron/model'
import './settings.css'

interface Props {
  ocr:OcrConfig
  setOcr(config:OcrConfig):void
  dav:DavConfig
  setDav(config:DavConfig):void
  sync():Promise<number>
  close():void
}

export function Settings({ocr,setOcr,dav,setDav,sync,close}:Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  useLayoutEffect(()=>{
    const node = ref.current!
    node.showModal()
    return ()=>node.close()
  },[])
  async function run() {
    setBusy(true)
    setStatus('正在合并笔记…')
    try { setStatus('同步完成，共 ' + await sync() + ' 份文档') }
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
      {ocr.mode==='api' ? <>
        <p>使用兼容 OCR.Space 的接口。在批注窗口点击「发送选区识别」时，仅发送框选图片和识别参数。请确认服务商可信。</p>
        <label>识别地址<input type="url" value={ocr.url} placeholder="https://…/parse/image"
          onChange={e=>setOcr({...ocr,url:e.target.value,key:''})}/></label>
        <label>API Key<input type="password" autoComplete="off" value={ocr.key} onChange={e=>setOcr({...ocr,key:e.target.value})}/></label>
      </> : <p>在 PDF 中框选图片后，可用 Windows 本机语言包识别文字，结果追加到批注，图片留在本机。</p>}
    </section>
    <section>
      <div className="service-row"><CloudSync/><strong>WebDAV 笔记同步</strong></div>
      <p>手动合并服务器和本机的全部笔记、截图、书签与进度。目录需已存在，使用 Folia-notes.json，原书和本机路径不会上传。删除操作不传播。</p>
      <fieldset disabled={busy}>
        <label>目录地址<input type="url" placeholder="https://…/dav/notes/" value={dav.url}
          onChange={e=>update({url:e.target.value,password:''})}/></label>
        <label>用户名<input autoComplete="off" value={dav.username} onChange={e=>update({username:e.target.value})}/></label>
        <label>应用密码<input type="password" autoComplete="off" value={dav.password}
          onChange={e=>update({password:e.target.value})}/></label>
      </fieldset>
      <div className="service-row"><span role="status">{status}</span><div className="grow"/>
        <button className="primary" disabled={!dav.url.trim() || busy} onClick={run}><CloudSync/>立即同步</button>
      </div>
    </section>
    <footer>设置即时生效，仅在本次运行中保留。重启后 OCR 关闭，地址和凭据清空。</footer>
  </dialog>
}
