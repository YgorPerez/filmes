// Throwaway (#4925): serves generated clips on the LAN as the phone would. node serve.mjs <folder> <port> <secret>
// /<secret>/<file> without CORS, /<secret>/cors/<file> with it. Anything else is 404. Logs each request as JSON.
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
const [folder, port, secret] = process.argv.slice(2)
const TYPES = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
}
createServer((req, res) => {
  const [, given, ...rest] = req.url.split('?')[0].split('/')
  const cors = rest[0] === 'cors'
  const file = cors ? rest[1] : rest[0]
  const ok = given === secret && /^[\w-]+\.(mp4|mkv|m3u8|ts)$/.test(file ?? '')
  const h = req.headers
  console.log(
    JSON.stringify({
      at: Date.now(),
      from: req.socket.remoteAddress,
      method: req.method,
      ok,
      file,
      cors,
      range: h.range,
      origin: h.origin,
      referer: h.referer,
      pna:
        h['access-control-request-private-network'] ??
        h['access-control-request-local-network'],
      agent: h['user-agent'],
    }),
  )
  if (cors) {
    res.setHeader('access-control-allow-origin', h.origin ?? '*')
    res.setHeader('access-control-allow-headers', 'range')
    res.setHeader('access-control-allow-private-network', 'true')
    res.setHeader(
      'access-control-expose-headers',
      'content-range, content-length',
    )
  }
  if (!ok) return res.writeHead(404).end()
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  const path = `${folder}/${file}`
  const { size } = statSync(path)
  const m = /^bytes=(\d+)-(\d*)$/.exec(h.range ?? '')
  const start = m ? +m[1] : 0
  const end = m && m[2] ? Math.min(+m[2], size - 1) : size - 1
  if (start >= size)
    return res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
  res.writeHead(m ? 206 : 200, {
    'content-type': TYPES[file.split('.').pop()],
    'accept-ranges': 'bytes',
    'content-length': end - start + 1,
    ...(m && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  if (req.method === 'HEAD') return res.end()
  const s = createReadStream(path, { start, end })
  s.on('error', () => res.destroy())
  res.on('close', () => s.destroy())
  s.pipe(res)
}).listen(+port, '0.0.0.0')
