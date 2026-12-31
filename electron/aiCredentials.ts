import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { defaultAi, type AiProfile, type AiSettings } from './aiMap'
import { validateConfig } from './aiService'
import { atomicWrite } from './library'

type Storage=Pick<Electron.SafeStorage,'isAsyncEncryptionAvailable'|'encryptStringAsync'|'decryptStringAsync'>

function check(input:AiSettings) {
  const {url,model,key}=validateConfig(input)
  const custom=input.custom
  if(typeof custom!=='boolean' || (!custom && (url!==defaultAi.url || ![defaultAi.model,'deepseek-v4-pro'].includes(model))))
    throw Error('AI 接口与所选模型不匹配')
  if(url.includes(key) || model.includes(key)) throw Error('请只在 API Key 栏填写密钥')
  return {url,model,custom,key}
}

// 接口地址与密钥一起加密。渲染层只能获取配置摘要，不能读出保存的密钥。
export class AiCredentials {
  private file:string
  constructor(root:string,private storage?:Storage) {
    this.file=join(root,'ai-config.enc')
  }

  private async read() {
    try {
      if(!await this.storage?.isAsyncEncryptionAvailable()) throw Error()
      const data=Buffer.from(readFileSync(this.file,'utf8'),'base64')
      const {result}=await this.storage!.decryptStringAsync(data)
      return check(JSON.parse(result))
    } catch {throw Error('无法读取本机 AI 配置，请重新填写或忘记 Key')}
  }

  async resolve(input:AiSettings) {
    if(input?.useSavedKey!==true) return check(input)
    const saved=await this.read()
    if(saved.url!==input.url || saved.custom!==input.custom || input.key!=='')
      throw Error('AI 接口已更改，请重新填写 API Key')
    return check({...saved,model:input.model})
  }

  async profile(input?:AiSettings|null):Promise<AiProfile|null> {
    if(input===null) {
      try {
        for(const file of [this.file+'.tmp',this.file]) if(existsSync(file)) unlinkSync(file)
        return null
      } catch {throw Error('无法删除本机 AI 配置，请重试')}
    }
    if(input===undefined && !existsSync(this.file)) return null
    const config=input===undefined ? await this.read() : await this.resolve(input)
    if(input!==undefined) {
      try {
        if(!await this.storage?.isAsyncEncryptionAvailable()) throw Error()
        const encrypted=await this.storage!.encryptStringAsync(JSON.stringify(config))
        atomicWrite(this.file,encrypted.toString('base64'))
      } catch {throw Error('本机加密保存失败。可取消勾选，仅在本次会话使用。')}
    }
    const {custom,url,model}=config
    return {custom,url,model}
  }
}
