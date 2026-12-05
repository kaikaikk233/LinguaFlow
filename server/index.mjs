import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { getRequestListener } from '@hono/node-server'
import { createApi } from './api.mjs'
import { createCatalog } from './catalog.mjs'

const port = Number(process.env.PORT || 5173)
const host = '127.0.0.1'
const development = process.argv.includes('--dev')
const catalog = createCatalog({ file: process.env.LINGUAFLOW_CATALOG_FILE || resolve('.linguaflow', 'catalog.json') })
const api = getRequestListener(createApi({ catalog }).fetch)
const root = resolve('dist')
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff' }
let vite

async function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return }
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  const file = resolve(root, '.' + pathname)
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(404).end(); return }
  const candidate = (await stat(file).catch(() => null))?.isFile() ? file : resolve(root, 'index.html')
  if ((candidate !== file && extname(pathname) && !pathname.startsWith('/read/')) || !(await stat(candidate).catch(() => null))?.isFile()) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': (types[extname(candidate)] ?? 'application/octet-stream'),
    'X-Content-Type-Options': 'nosniff' })
  if (req.method === 'HEAD') res.end()
  else createReadStream(candidate).on('error', () => res.destroy()).pipe(res)
}

const server = createServer((req, res) => {
  if (req.url?.startsWith('/api/')) { void api(req, res); return }
  if (vite) {
    vite.middlewares(req, res, () => res.writeHead(404).end())
    return
  }
  void serveStatic(req, res).catch(() => res.writeHead(400).end())
})
if (development) {
  const { createServer: createVite } = await import('vite')
  vite = await createVite({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' })
} else {
  try { await stat(resolve(root, 'index.html')) }
  catch { console.error('缺少构建产物，请先运行 npm run build。'); process.exit(1) }
}
server.listen(port, host, () => {
  console.log('LinguaFlow  http://' + host + ':' + server.address().port)
  catalog.start()
})
server.once('close', () => catalog.stop())
