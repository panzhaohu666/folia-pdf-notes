const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')

test('桌面入口检查无效文件、页码、缺失变量和 Python 依赖，返回中文错误',()=>{
  function reject(patch,expected) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('FOLIA_')))
    const result = spawnSync(process.execPath,['scripts/desktop.mjs'],{
      encoding:'utf8',windowsHide:true,env:{...env,npm_execpath:'npm',...patch}
    })
    assert.equal(result.status,1)
    assert.match(result.stderr,expected)
  }
  reject({FOLIA_TEST_PDF:'.test-data/missing-file-for-check.pdf'},/FOLIA_TEST_PDF 指定的文件不存在/)
  reject({FOLIA_TEST_PAGE:'0'},/必须是正整数/)
  reject({FOLIA_TEST_QUERY:'搜索'},/请同时设置 FOLIA_TEST_PDF/)
  reject({Path:'',PATH:''},/需要可用的 python 和 pypdf/)
})
