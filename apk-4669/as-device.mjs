// Asks the fixture server as the app on a device does: Host and Origin
// localhost:5182, through a forwarder that stands for `adb reverse`, and every
// address that comes back followed the same way. No app, device or emulator.
//   node as-device.mjs <address of the forwarder> <host site port> <host google port>
import { request } from 'node:http'
const [, , via, sitePort, googlePort] = process.argv
const SITE = 'http://localhost:5182'
let bad = 0
const check = (what, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`)
  if (!ok) bad++
}
const seen = []
function ask(address, { method = 'GET', headers = {}, body } = {}) {
  const url = new URL(address)
  if (url.hostname !== 'localhost' || !['5181', '5182'].includes(url.port))
    throw new Error(`the device cannot reach ${url.origin}`)
  return new Promise((resolve, reject) => {
    const began = Date.now()
    const out = request(
      {
        host: via,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: { host: url.host, origin: SITE, ...headers },
      },
      (reply) => {
        const parts = []
        reply.on('data', (part) => parts.push(part))
        reply.on('error', reject)
        reply.on('end', () => {
          const bytes = Buffer.concat(parts)
          const text = bytes.toString('latin1')
          const told =
            JSON.stringify(reply.headers) +
            (/json|html|text/.test(reply.headers['content-type'] ?? '')
              ? text
              : '')
          for (const port of [sitePort, googlePort])
            if (
              port !== '5181' &&
              port !== '5182' &&
              new RegExp(`(localhost|127\\.0\\.0\\.1)(:|%3A)${port}`, 'i').test(
                told,
              )
            )
              seen.push(`${address} names the port ${port} of the host`)
          resolve({
            status: reply.statusCode,
            headers: reply.headers,
            bytes,
            ms: Date.now() - began,
            json: () => JSON.parse(bytes.toString('utf8')),
          })
        })
      },
    )
    out.on('error', reject)
    out.end(body)
  })
}
const api = async (action, token, body) => {
  const reply = await ask(`${SITE}/api/tv/${action}`, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
  })
  return { status: reply.status, ms: reply.ms, ...reply.json() }
}
const health = await ask(`${SITE}/saude`)
check('the site answers', health.status === 200)
const code = await api('codigo')
check('a TV gets a code', code.status === 200, `${code.url}`)
check('its link has the port of the device', new URL(code.url).origin === SITE)
const { login, cases } = (await ask('http://localhost:5181/casos')).json()
check('the fake Google answers', Boolean(login), `${cases.length} cases`)
const tv = await api('entrar', undefined, login)
check(
  'the app signs in with the login of the Casa',
  tv.status === 200 && Boolean(tv.deviceToken),
)
const token = tv.deviceToken
const base = {
  household: 'casa-do-bruno',
  attendees: ['bruno'],
  from: 0,
  step: true,
  failedFiles: [],
  blocked: [],
  links: [],
  chooser: 'bruno',
  sources: true,
  maxResolution: 2160,
  pickedQuality: false,
  torrents: true,
  check: true,
  capabilities: { video: ['H.264'], audio: [] },
  context: { client: 'app', device: 'tv' },
}
const play = crypto.randomUUID()
const first = await api('resolver', token, { ...base, play, film: 'tt9000101' })
if (first.error === 'playback_terms') {
  const page = await api('termos-reproducao', token, {
    household: 'casa-do-bruno',
    person: 'bruno',
    version: first.version ?? 1,
  })
  console.log('terms accepted:', page.status)
}
const say = (r) =>
  JSON.stringify({
    status: r.status,
    ms: r.ms,
    url: r.url,
    resolution: r.resolution,
    error: r.error,
    advance: r.advance && {
      reason: r.advance.reason,
      remaining: r.advance.remaining,
    },
    failures: r.failures && Object.values(r.failures),
    skipped: r.skipped,
    remaining: r.remaining,
    list: r.sourceDetails?.map((d) => d.resolution),
  })
const heightOf = (r, id) =>
  r.sourceDetails?.find((d) => d.fileId === id)?.resolution
async function through(film, body = {}) {
  const r = await api('resolver', token, {
    ...base,
    play: crypto.randomUUID(),
    film,
    ...body,
  })
  console.log(
    `  ${film} ${JSON.stringify(body)} -> ${say(r)} opened ${heightOf(r, r.fileId)}`,
  )
  return r
}
async function clip(address, range = 'bytes=100-1099') {
  const r = await ask(address, { headers: { range } })
  return {
    ...r,
    ok:
      r.status === 206 &&
      r.bytes.length === 1000 &&
      r.headers['content-range'].startsWith('bytes 100-1099/'),
  }
}
const p101 = await through('tt9000101')
check('a play opens the 1080p', heightOf(p101, p101.fileId) === 1080)
check('the clip streams by range', (await clip(p101.url)).ok, p101.url)
console.log('case 1: an exact quality whose only copy is slow')
const slow = await through('tt9000101', { exactQuality: 720, anyAudio: true })
check(
  'it is waited for',
  heightOf(slow, slow.fileId) === 720 && slow.ms >= 9500 && slow.ms < 15000,
  `${slow.ms} ms`,
)
check('its clip streams', (await clip(slow.url)).ok)
console.log('case 2: a slow copy with a good alternative')
const other = await through('tt9000102')
check(
  'the alternative plays after half of the time',
  heightOf(other, other.fileId) === 720 && other.ms >= 7000 && other.ms < 10000,
  `${other.ms} ms`,
)
console.log(
  '  failures',
  JSON.stringify(other.failures),
  'rejected',
  other.rejectedFiles?.length,
  'list',
  other.sourceDetails?.map((d) => d.resolution),
)
console.log('case 3: a file being prepared')
const prep = await through('tt9000103', { exactQuality: 720, anyAudio: true })
check(
  'it says preparing',
  prep.status === 202 && prep.advance.reason === 'preparing',
)
const legacy = await through('tt9000103', {
  exactQuality: 720,
  anyAudio: true,
  step: undefined,
  quality: 720,
})
check('without steps it is a 409', legacy.status === 409)
await ask('http://localhost:5181/casos/preparado')
const done = await through('tt9000103', { exactQuality: 720, anyAudio: true })
check('once prepared it plays', heightOf(done, done.fileId) === 720)
console.log('case 4: refused copies')
const one = await through('tt9000104', { exactQuality: 720, anyAudio: true })
check('the refusal is said', one.advance?.reason === 'file_restricted')
const two = await through('tt9000104', {
  exactQuality: 720,
  anyAudio: true,
  failedFiles: [one.advance.fileId],
  from: one.advance.next,
})
check(
  'the copy that is gone too',
  two.advance?.reason === 'no_source' || heightOf(two, two.fileId) === 1080,
)
console.log('case 5: a lost connection')
const lost = await through('tt9000105')
check('the paced 1080p opens', heightOf(lost, lost.fileId) === 1080)
const cut = ask(lost.url).then(
  (r) =>
    r.bytes.length < Number(r.headers['content-length']) ? 'cut' : 'whole',
  (e) => `cut: ${e.code}`,
)
await new Promise((r) => setTimeout(r, 2500))
await ask('http://localhost:5181/casos/cair')
check('the clip in play is cut', (await cut).startsWith('cut'), await cut)
check(
  'a new request is refused',
  await ask(lost.url).then(
    () => false,
    () => true,
  ),
)
const still = await through('tt9000105')
check('the site still answers', still.status === 200)
await ask('http://localhost:5181/casos/voltar')
check('and the clip is back', (await clip(lost.url)).ok)
console.log('case 6: another quality at once, for the second player')
const second = await through('tt9000201')
const next = await through('tt9000201', { exactQuality: 720, anyAudio: true })
check(
  '1080p, then 720p with no wait',
  heightOf(second, second.fileId) === 1080 &&
    heightOf(next, next.fileId) === 720 &&
    next.ms < 3000,
)
console.log('the record of the clips')
const record = async () =>
  (await ask('http://localhost:5181/casos/pedidos')).json()
const before = (await record()).requests.length
const playing = await through('tt9000101')
await clip(playing.url, 'bytes=0-')
const picked = await through('tt9000101', { exactQuality: 720, anyAudio: true })
await clip(picked.url, 'bytes=0-')
const { requests, clips } = await record()
const told = requests.slice(before)
console.log(told.map((one) => '  ' + Object.values(one).join(' ')).join('\n'))
check(
  'it has the title, the quality, the picture and the bytes of both',
  told.length === 2 &&
    told.every(
      (one) =>
        one.title === 'O Farol de Areia' &&
        one.bytes === '0-' &&
        !Number.isNaN(Date.parse(one.time)),
    ) &&
    told[0].quality === '1080p' &&
    told[0].picture === '1920x800',
)
check(
  'after the pick, the other quality',
  told[1]?.quality === '720p' && told[1]?.picture === '1280x534',
)
const all = JSON.stringify(requests)
check(
  'it has no address, token, password or header',
  ![
    token,
    login.password,
    login.identifier,
    'http',
    'localhost',
    '.webm',
    'earer',
    'origin',
  ].some((one) => all.includes(one)),
)
/** The size a WebM says of its picture: PixelWidth and PixelHeight. */
const sizeOf = (bytes) => {
  const number = (id) => {
    const at = bytes.indexOf(Buffer.from([id, 0x82]))
    return at < 0 ? 0 : bytes.readUInt16BE(at + 2)
  }
  return `${number(0xb0)}x${number(0xba)}`
}
for (const [path, { picture }] of Object.entries(clips)) {
  const { bytes } = await ask('http://localhost:5181' + path)
  check(
    `${path} has the picture it says`,
    sizeOf(bytes) === picture,
    `${sizeOf(bytes)}`,
  )
}
check(
  'no address given to the device has a port of the host',
  !seen.length,
  seen.join('; '),
)
process.exit(bad ? 1 : 0)
