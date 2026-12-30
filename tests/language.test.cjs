const {test}=require('node:test')
const assert=require('node:assert/strict')
const {windowsOcr,ocrLanguages}=require('../desktop/windowsOcr')
test('Windows OCR 枚举本机可选语言，拒绝异常语言参数',{skip:process.platform!=='win32'},async()=>{
  const tags=await ocrLanguages()
  assert.ok(Array.isArray(tags))
  for(const tag of tags)assert.equal(Intl.getCanonicalLocales(tag).length,1)
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  await assert.rejects(windowsOcr(image,'en-US;'),/语言无效/)
  await assert.rejects(windowsOcr(image,'list'),/语言无效/)
})
