import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import 'electron'
mkdirSync('public/pdfjs', { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + dir, 'public/pdfjs/' + dir, { recursive: true })
}

// 所有前端依赖都由 Vite 打入产物，同时携带相应的开源许可。
mkdirSync('public/licenses', { recursive: true })
for (const name of ['react','react-dom','scheduler','pdfjs-dist','markdown-it','lucide-react',
  'entities','linkify-it','mdurl','punycode.js','uc.micro']) {
  const root = 'node_modules/' + name
  const file = readdirSync(root).find(x => /^license/i.test(x))
  if (!file) throw Error('找不到依赖许可证 ' + name)
  cpSync(root + '/' + file, 'public/licenses/' + name + '.txt')
}
cpSync('LICENSE', 'public/licenses/Folia.txt')
