const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {AiCredentials}=require('../desktop/aiCredentials')
const {defaultAi}=require('../desktop/aiMap')

function fixture() {
  fs.mkdirSync('.test-data',{recursive:true})
  const root=fs.mkdtempSync('.test-data/credentials-')
  const file=path.join(root,'ai-config.enc')
  const values=new Map()
  // 这里只模拟系统存储的成功和失败，Windows 实际加解密由桌面脚本验证。
  const storage={
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async text=>{
      const id=randomUUID()
      values.set(id,text)
      return Buffer.from(id)
    },
    decryptStringAsync:async data=>({result:values.get(data.toString())})
  }
  const store=new AiCredentials(root,storage)
  return {root,file,storage,store,config:{...defaultAi,key:randomUUID()}}
}

test('记住 AI 配置仅返回模型和接口，限制原服务，允许同一服务换模型，忘记后不可再用',async()=>{
  const {root,file,storage,store,config}=fixture()
  assert.equal(await store.profile(),null)
  const profile=await store.profile(config)
  assert.deepEqual(profile,{custom:false,url:config.url,model:config.model})
  assert.ok(!fs.readFileSync(file).includes(config.key))
  const reopened=new AiCredentials(root,storage)
  const reuse={...profile,key:'',useSavedKey:true,model:'deepseek-v4-pro'}
  assert.ok((await reopened.resolve(reuse)).key===config.key)
  for(const patch of [{url:config.url+'/'},{custom:true},{url:'https://example.invalid/chat/completions',custom:true}])
    await assert.rejects(reopened.resolve({...reuse,...patch}),/接口/)
  await reopened.profile(reuse)
  assert.equal((await reopened.profile()).model,reuse.model)
  await reopened.profile(null)
  assert.equal(await reopened.profile(),null)
  await assert.rejects(reopened.resolve(reuse),/重新/)
})

test('系统加密不可用时不写明文，损坏、加密失败时不泄露 Key、不覆盖原件',async()=>{
  const {file,storage,store,config}=fixture()
  storage.isAsyncEncryptionAvailable=async()=>false
  await assert.rejects(store.profile(config),/加密/)
  assert.ok(!fs.existsSync(file) && !fs.existsSync(file+'.tmp'))
  storage.isAsyncEncryptionAvailable=async()=>true
  await store.profile(config)
  const before=fs.readFileSync(file)
  storage.encryptStringAsync=async()=>{throw Error(config.key)}
  await assert.rejects(store.profile(config),e=>!e.message.includes(config.key) && /保存/.test(e.message))
  assert.deepEqual(fs.readFileSync(file),before)
  fs.writeFileSync(file,'damaged')
  await assert.rejects(store.profile(),/重新/)
  await store.profile(null)
  assert.equal(await store.profile(),null)
})
