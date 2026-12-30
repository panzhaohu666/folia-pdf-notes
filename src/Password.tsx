import { useLayoutEffect, useRef } from 'react'
import { LockKeyhole } from 'lucide-react'

export interface Prompt { wrong:boolean; respond(value:string|null):void }

export function Password({wrong,respond}:Prompt) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(()=>{
    const node = dialog.current!
    node.showModal()
    input.current?.focus()
    return ()=>node.close()
  },[])
  function finish(cancel=false) {
    const field = input.current!
    const value = cancel ? null : field.value
    field.value = ''
    respond(value)
  }
  return <dialog className="editor password" aria-label="打开加密 PDF" ref={dialog} onCancel={()=>finish(true)}>
    <header><LockKeyhole/><strong>打开加密 PDF</strong></header>
    <p>{wrong ? '密码错误，请重新输入。' : '请输入文档的打开密码。'}</p>
    <input type="password" aria-label="文档密码" ref={input} autoComplete="off" spellCheck={false}
      onKeyDown={e=>{
        if (e.key==='Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          finish()
        }
      }}/>
    <footer><small>仅用于本次打开，密码不会保存。</small><div className="grow"/>
      <button onClick={()=>finish(true)}>取消</button><button className="primary" onClick={()=>finish()}>打开文档</button>
    </footer>
  </dialog>
}
