import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }
function run(command, args, failure) {
  const child = spawnSync(command, args, { env, stdio:'inherit', windowsHide:true })
  if (child.error || child.status !== 0) throw Error(failure)
}

async function prepare() {
  for (const key of ['FOLIA_TEST_PDF','FOLIA_TEST_EPUB','FOLIA_TEST_SECOND_PDF','FOLIA_TEST_EXE']) {
    if (env[key] && !statSync(env[key],{throwIfNoEntry:false})?.isFile()) {
      throw Error(key+' 指定的文件不存在，请检查路径或清除此变量以使用默认测试。')
    }
  }
  if (env.FOLIA_TEST_PAGE && (!/^[1-9]\d*$/.test(env.FOLIA_TEST_PAGE) ||
      !Number.isSafeInteger(Number(env.FOLIA_TEST_PAGE)))) throw Error('FOLIA_TEST_PAGE 必须是正整数。')
  if (!env.FOLIA_TEST_PDF && (env.FOLIA_TEST_PAGE || env.FOLIA_TEST_QUERY)) {
    throw Error('自定义页码或搜索词时请同时设置 FOLIA_TEST_PDF。')
  }
  if (!process.env.npm_execpath) throw Error('请从项目根目录运行 npm run test:desktop。')
  for (const name of ['pdf-lib','playwright-core','electron','@napi-rs/canvas','pdfjs-dist']) {
    try { import.meta.resolve(name) }
    catch { throw Error('缺少 '+name+'，请先在项目中执行 npm ci（保留可选依赖）。') }
  }
  run('python',['-c','import pypdf; from pypdf.annotations import Link'],
    '需要可用的 python 和 pypdf，请激活项目虚拟环境并执行 python -m pip install pypdf==6.14.2。')
  run(process.execPath,[env.npm_execpath,'run',env.FOLIA_TEST_EXE?'prepare:app':'compile'],
    '编译或准备资源失败，请检查 npm ci 及 Electron 运行库。')

  mkdirSync('.test-data',{recursive:true})
  const dir = resolve(mkdtempSync('.test-data/desktop-'))
  env.FOLIA_FIXTURES = dir
  const { PDFDocument } = await import('pdf-lib')
  const book = await PDFDocument.create()
  for (let p=1; p<=10; p++) {
    const page = book.addPage([540,780])
    page.drawText('Folia desktop reading sample '+p,{x:42,y:730,size:16})
    page.drawText('Network layers and protocols',{x:42,y:610,size:12})
    page.drawText('End of section '+p,{x:42,y:120,size:12})
  }
  const study = join(dir,'study.pdf')
  writeFileSync(study,await book.save())
  run('python',['tests/samples.py','--desktop',dir],'生成桌面样例失败，请检查 Python 版本和 pypdf。')
  const rotation = join(dir,'rotation.pdf')
  const form = await PDFDocument.load(readFileSync(rotation))
  form.getForm().createTextField('Test').addToPage(form.getPage(0),{x:43,y:80,width:150,height:22})
  writeFileSync(join(dir,'form.pdf'),await form.save())
  if (!env.FOLIA_TEST_PDF) {
    console.log('未指定 FOLIA_TEST_PDF，使用自动生成的十页文档。')
    env.FOLIA_TEST_PDF = study
    env.FOLIA_TEST_PAGE = '2'
    env.FOLIA_TEST_QUERY = 'Network'
    env.FOLIA_TEST_SECOND_PDF ||= rotation
  }
  if (!env.FOLIA_TEST_EPUB) {
    console.log('未指定 FOLIA_TEST_EPUB，使用自动生成的两节 EPUB。')
    env.FOLIA_TEST_EPUB = join(dir,'coast.epub')
  }
}

try {
  await prepare()
  const tests = ['reader','password','pdf-export','epub-style','segments']
  for (const test of tests) {
    const script = 'tests/'+test+'.mjs'
    console.log('正在运行 '+script)
    run(process.execPath,[script],script+' 失败。请检查桌面会话、应用依赖及样例。自选 PDF 需从指定页起连续三页有文字，EPUB 前两节需有段落。')
  }
  console.log('桌面测试全部通过，共 '+tests.length+' 项。')
} catch (error) {
  console.error('桌面测试中止，'+error.message)
  process.exitCode = 1
}
