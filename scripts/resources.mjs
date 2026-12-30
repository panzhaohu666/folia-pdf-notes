import { cpSync, mkdirSync } from 'node:fs'
import 'electron'
mkdirSync('public/pdfjs', { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + dir, 'public/pdfjs/' + dir, { recursive: true })
}
