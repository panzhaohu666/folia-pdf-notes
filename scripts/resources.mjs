import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import 'electron'
mkdirSync('public/pdfjs', { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + dir, 'public/pdfjs/' + dir, { recursive: true })
}

// 所有前端依赖都由 Vite 打入产物，同时携带相应的开源许可。
mkdirSync('public/licenses', { recursive: true })
for (const name of ['react','react-dom','scheduler','pdfjs-dist','markdown-it','lucide-react',
  'entities','linkify-it','mdurl','punycode.js','uc.micro','epubjs','@xmldom/xmldom',
  'jszip','pako','lie','immediate','setimmediate','readable-stream','pdf-lib','@pdf-lib/upng',
  '@pdf-lib/standard-fonts','pdf-lib/node_modules/tslib']) {
  const root = 'node_modules/' + name
  const file = readdirSync(root).find(x => /^license/i.test(x))
  if (!file) throw Error('找不到依赖许可证 ' + name)
  cpSync(root + '/' + file, 'public/licenses/' + name.replaceAll('/', '-') + '.txt')
}
cpSync('LICENSE', 'public/licenses/Folia.txt')
// path-webpack 在 npm 包中声明 MIT，未附独立许可文件。
const pathModule = JSON.parse(readFileSync('node_modules/path-webpack/package.json', 'utf8'))
if (pathModule.license !== 'MIT') throw Error('请检查 path-webpack 许可证')
const mit = readFileSync('LICENSE','utf8').split('Permission is hereby granted')[1]
writeFileSync('public/licenses/path-webpack.txt',
  'path-webpack · MIT License\nCopyright (c) ' + pathModule.author + '\n\nPermission is hereby granted' + mit)
