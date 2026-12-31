import { type Library } from './library'
import type { DavConfig, OcrConfig } from './model'

// 外部服务只接受显式 HTTPS 地址，本机回环允许自托管服务和隔离测试。
export function endpoint(value:string) {
  let url:URL
  try { url = new URL(value.trim()) }
  catch { throw Error('请输入完整的服务地址') }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Error('外部服务必须使用 HTTPS')
  if (url.username || url.password || url.search || url.hash) throw Error('请使用不含账号、参数和片段的服务地址')
  return url
}
async function request(url:URL, init:RequestInit) {
  try {
    return await fetch(url,{ ...init,redirect:'manual',signal:AbortSignal.timeout(45_000) })
  } catch (e) {
    if (e instanceof Error && e.name === 'TimeoutError') throw Error('连接超时，请稍后重试')
    throw Error('连接失败，请检查地址、网络和服务证书')
  }
}
export async function readText(response:Response,limit:number) {
  if (!response.body) throw Error('服务没有返回内容')
  const reader = response.body.getReader()
  const chunks:Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const {value,done} = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw Error('服务返回的内容过大，已中止操作')
    }
    chunks.push(value)
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
}
async function failure(response:Response,action:string):Promise<never> {
  await response.body?.cancel()
  if ((response.status===412 || response.status===409) && action.includes('WebDAV')) {
    const modified=Date.parse(response.headers.get('last-modified')??'')
    const time=Number.isFinite(modified)?'远端修改于 '+new Date(modified).toLocaleString('zh-CN'):
      '检测于 '+new Date().toLocaleString('zh-CN')
    throw Error('远端 Folia-notes.json 同步冲突（'+time+'），已停止，请重新同步')
  }
  throw Error(action + '失败（HTTP ' + response.status + '）')
}

const maxBackup = 128 * 1024 * 1024
function davConnection(config:DavConfig) {
  const url = endpoint(config.url)
  url.pathname=url.pathname.replace(/\/*$/,'/')
  const headers = new Headers()
  if (config.username || config.password) {
    if (!config.username || config.username.includes(':')) throw Error('请填写有效的 WebDAV 用户名')
    headers.set('Authorization','Basic '+Buffer.from(config.username+':'+config.password).toString('base64'))
  }
  return {url,headers}
}

export async function checkWebDav(config:DavConfig) {
  const {url,headers}=davConnection(config)
  headers.set('Depth','0')
  const response=await request(url,{method:'PROPFIND',headers})
  if(response.status!==207) return failure(response,'检查 WebDAV 目录')
  await response.body?.cancel()
}

export async function syncWebDav(library:Library, config:DavConfig, counts:ReadonlyMap<string,number>) {
  const {url,headers}=davConnection(config)
  url.pathname+='Folia-notes.json'
  const response = await request(url,{method:'GET',headers})
  let raw:string | undefined
  if (response.status === 404) {
    await response.body?.cancel()
    headers.set('If-None-Match','*')
  } else if (response.status === 200) {
    const etag = response.headers.get('ETag')
    if (!etag || !/^"[^"]*"$/.test(etag)) {
      await response.body?.cancel()
      throw Error('服务器未提供强 ETag，无法判断远端文件是否被修改，已停止同步')
    }
    headers.set('If-Match',etag)
    raw = await readText(response,maxBackup)
  } else return failure(response,'读取 WebDAV')

  // 先完整校验和合并，条件写入成功后才应用到本地。同期编辑的远端版本不会被覆盖。
  const local = new Map(library.all().map(b=>[b.id,b]))
  const merged = raw === undefined ? [] : library.prepareMerge(raw,counts,true)
  for (const book of merged) local.set(book.id,book)
  const body = JSON.stringify({version:1,books:[...local.values()]})
  if (Buffer.byteLength(body) > maxBackup) throw Error('整库备份超过 128 MiB，已取消同步')
  headers.set('Content-Type','application/json; charset=utf-8')
  const uploaded = await request(url,{method:'PUT',headers,body})
  if (![200,201,204].includes(uploaded.status)) return failure(uploaded,'写入 WebDAV')
  await uploaded.body?.cancel()
  for (const book of merged) library.save(book)
  return local.size
}

export async function apiOcr(config:OcrConfig, image:string) {
  if (config.mode !== 'api') throw Error('没有启用接口识别')
  const url = endpoint(config.url)
  if (!config.key.trim() || /[\r\n]/.test(config.key)) throw Error('请填写有效的 API Key')
  const form = new FormData()
  form.append('base64Image',image)
  form.append('language','chs')
  form.append('isOverlayRequired','false')
  const res = await request(url,{method:'POST',headers:{apikey:config.key.trim()},body:form})
  if (res.status !== 200) return failure(res,'文字识别')
  const payload = JSON.parse(await readText(res,4*1024*1024))
  if (payload?.IsErroredOnProcessing || !Array.isArray(payload?.ParsedResults)) throw Error('识别失败，请检查服务地址和 API Key')
  const text = payload.ParsedResults.map((p:{ParsedText?:string})=>typeof p?.ParsedText === 'string' ? p.ParsedText.trim() : '')
    .filter(Boolean).join('\n')
  if (!text) throw Error('未识别到文字，请重新框选或放大页面')
  return text as string
}
