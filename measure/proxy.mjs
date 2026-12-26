// Between the emulator and the fixture's site: serves a drawn poster of the size asked in place of TMDB's, can hold the
// answers of some addresses, and says when each request arrived. Nothing leaves the machine.
//   GET /__hold?path=<regex>&ms=<n> · GET /__asked → the requests since the last time, [ms since epoch, path]
import http from 'node:http'
import { readFileSync } from 'node:fs'
let hold, asked = []
const seen = {}
const pictures = JSON.parse(readFileSync(process.argv[2], 'utf8')).map((p) => readFileSync(p))
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__hold') { hold = url.searchParams.get('path') ? { path: new RegExp(url.searchParams.get('path')), ms: +url.searchParams.get('ms') } : undefined; return res.end('ok') }
  if (url.pathname === '/__asked') { res.end(JSON.stringify(asked)); asked = []; return }
  if (url.pathname.startsWith('/__img/')) {
    let n = 0; for (const c of url.pathname.split('/').pop()) n = (n * 31 + c.charCodeAt(0)) >>> 0
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' }); return res.end(pictures[n % pictures.length])
  }
  asked.push([Date.now(), req.method + ' ' + req.url.slice(0, 160)])
  const kind = req.url.replace(/\?.*/, ''); if (!seen[kind]) { seen[kind] = 1; console.log(req.method, req.url.slice(0, 160)) }
  const headers = { ...req.headers }; delete headers['accept-encoding']
  const wait = hold?.path.test(req.url) ? hold.ms : 0
  const up = http.request({ host: '127.0.0.1', port: 5182, method: req.method, path: req.url, headers }, (got) => {
    const parts = []
    got.on('data', (d) => parts.push(d))
    got.on('end', () => {
      let body = Buffer.concat(parts); const h = { ...got.headers }
      if (/json|html/.test(h['content-type'] ?? '')) {
        body = Buffer.from(body.toString('utf8').replace(/https:\/\/image\.tmdb\.org\/t\/p\//g, 'http://localhost:5182/__img/'))
        delete h['content-length']; delete h['transfer-encoding']; h['content-length'] = body.length
      }
      setTimeout(() => { res.writeHead(got.statusCode, h); res.end(body) }, wait)
    })
  })
  up.on('error', (e) => { res.writeHead(502); res.end(String(e)) })
  req.pipe(up)
}).listen(5190, () => console.log('proxy on 5190'))
