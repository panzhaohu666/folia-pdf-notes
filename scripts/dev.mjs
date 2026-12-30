import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'

const server = await createServer()
await server.listen()
const url = server.resolvedUrls.local[0]
console.log('页笺开发服务', url)
const child = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, FOLIA_DEV_URL: url } })
child.once('exit', async code => {
  await server.close()
  process.exitCode = code ?? 1
})
process.once('SIGINT', () => child.kill())
