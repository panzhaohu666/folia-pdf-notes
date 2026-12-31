const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const {mkdirSync,mkdtempSync,readFileSync,writeFileSync} = require('node:fs')
const {join} = require('node:path')
const {createHash} = require('node:crypto')

function run(script,args,ok=true) {
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File','scripts/'+script+'.ps1',...args],
    {encoding:'utf8',windowsHide:true})
  assert.equal(result.status,ok ? 0 : 1,result.stderr)
}

test('发行清单支持只有安装包或同时存在 latest.yml，摘要与文件名可直接校验',{skip:process.platform!=='win32'},()=>{
  mkdirSync('.test-data',{recursive:true})
  const root=mkdtempSync('.test-data/checksum-')
  const name='Folia Setup.exe', exe=join(root,name)
  const expected=[]
  for(const asset of [name,'latest.yml']){
    const data=Buffer.from('test file '+asset)
    writeFileSync(join(root,asset),data)
    expected.push(createHash('sha256').update(data).digest('hex')+'  '+asset)
    run('checksums',['-Installer',exe])
    assert.equal(readFileSync(join(root,'SHA256SUMS.txt'),'utf8'),expected.join('\n')+'\n')
  }
  run('checksums',['-Installer',join(root,'latest.yml')],false)
})

test('自签名预演不写入证书或覆盖输入，拒绝非 EXE',{skip:process.platform!=='win32'},()=>{
  mkdirSync('.test-data',{recursive:true})
  const file=join(mkdtempSync('.test-data/sign-'),'sample.exe')
  writeFileSync(file,'test')
  const args=['-Thumbprint','a'.repeat(40),'-WhatIf','-ExePath']
  run('self-sign',['-Create','-WhatIf'])
  run('self-sign',[...args,file])
  run('self-sign',[...args,'package.json'],false)
  assert.equal(readFileSync(file,'utf8'),'test')
})
