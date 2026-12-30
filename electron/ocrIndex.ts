import { existsSync,mkdirSync,readFileSync,unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite } from './library'
import type { OcrIndex } from './model'

// 全文识别属于可重建的本机缓存，单独存储，避免进入笔记、备份或同步。
export function indexFile(root:string,id:string,total:number,update?:OcrIndex|null):OcrIndex {
  if(!/^[a-f0-9]{64}$/.test(id)) throw Error('索引编号无效')
  const dir=join(root,'ocr'),file=join(dir,id+'.json')
  if(update===null) {
    if(existsSync(file)) unlinkSync(file)
    return {}
  }
  const data=update ?? (existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{})
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.entries(data).some(([p,text])=>
    !/^[1-9]\d*$/.test(p)||+p>total||typeof text!=='string')) throw Error('识别索引无效，请清除后重建')
  if(update!==undefined) {
    mkdirSync(dir,{recursive:true})
    atomicWrite(file,JSON.stringify(data))
  }
  return data
}
