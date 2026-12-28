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
/** The size a WebM says of its picture: PixelWidth and PixelHeight. */
const sizeOf = (bytes) => {
  const number = (id) => {
    const at = bytes.indexOf(Buffer.from([id, 0x82]))
    return at < 0 ? 0 : bytes.readUInt16BE(at + 2)
  }
  return `${number(0xb0)}x${number(0xba)}`
}
const PICTURE = { 1080: '1920x800', 720: '1280x534' }
const record = async () =>
  (await ask('http://localhost:5181/casos/pedidos')).json()
/** What she asked for last. Every clip asked for until the next thing she asks
 * for is of its quality: another one there is a quality that plays unsaid. */
let open
async function closePick() {
  if (!open) return
  const { what, height, plays, from } = open
  open = undefined
  const told = (await record()).requests.slice(from)
  console.log(
    `  the record of "${what}": ${told.length ? '' : 'no request of a clip'}`,
  )
  for (const one of told) console.log('    ' + Object.values(one).join(' '))
  const others = told.filter(
    (one) => one.picture !== PICTURE[height] || one.quality !== `${height}p`,
  )
  check(`${what}: no clip of another size`, !others.length)
  if (plays)
    check(
      `${what}: a clip of ${PICTURE[height]} was sent`,
      told.some(
        (one) => one.picture === PICTURE[height] && one.answer === 'sent',
      ),
    )
  else
    check(
      `${what}: nothing was sent`,
      !told.some((one) => one.answer === 'sent'),
    )
}
async function begin(what, height, plays) {
  await closePick()
  open = { what, height, plays, from: (await record()).requests.length }
}
/** Asks for the whole clip, as the player does. */
const follow = (url) =>
  ask(url, { headers: { range: 'bytes=0-' } }).then(
    (r) => ({ sent: r.status === 206, size: sizeOf(r.bytes) }),
    (error) => ({ sent: false, error: error.code }),
  )

/** A play in Automática, which opens in `height`. */
async function start(film, height) {
  await begin(`${film} in Automática`, height, true)
  const r = await through(film)
  const got = r.url ? await follow(r.url) : {}
  check(
    `it opens in ${height}p`,
    heightOf(r, r.fileId) === height && got.size === PICTURE[height],
    got.size,
  )
  return r
}
/** A pick of `height`: each copy of it is asked for in turn, as a player does,
 * until one opens or none is left. An answer of another height is a failure of
 * this check, whatever it is: nothing takes the place of a pick unsaid. */
async function pick(film, height, plays, what = `${film}, ${height}p picked`) {
  await begin(what, height, plays)
  const failedFiles = [],
    reasons = []
  const began = Date.now()
  let from = 0
  for (;;) {
    const r = await through(film, {
      exactQuality: height,
      anyAudio: true,
      failedFiles,
      from,
    })
    const ms = Date.now() - began
    if (r.url) {
      const opened = heightOf(r, r.fileId)
      check(
        `${what}: the answer opens ${height}p, and no other`,
        opened === height,
        `${opened}p`,
      )
      return { r, ms, reasons, got: await follow(r.url) }
    }
    const reason = r.advance?.reason ?? r.error
    check(
      `${what}: it says why a copy does not open, and gives no address`,
      Boolean(reason) && !r.torrent,
      `${r.status} ${reason}`,
    )
    reasons.push(reason)
    if (r.advance?.fileId) failedFiles.push(r.advance.fileId)
    from = r.advance?.next ?? from
    const left = r.sourceDetails?.some(
      (d) => d.resolution === height && !failedFiles.includes(d.fileId),
    )
    if (!r.advance || !left) return { r, ms, reasons, failedFiles, from }
  }
}

const p101 = await start('tt9000101', 1080)
const part = await ask(p101.url, { headers: { range: 'bytes=100-1099' } })
check(
  'the clip streams by range',
  part.status === 206 &&
    part.bytes.length === 1000 &&
    part.headers['content-range'].startsWith('bytes 100-1099/'),
  p101.url,
)
console.log('case 1: an exact quality whose only copy is slow')
const slow = await pick('tt9000101', 720, true)
check(
  'it is waited for',
  slow.ms >= 9500 && slow.ms < 15000 && slow.got?.size === PICTURE[720],
  `${slow.ms} ms ${slow.got?.size}`,
)
console.log('case 2: a slow copy with a good alternative')
const other = await start('tt9000102', 720)
check(
  'the alternative plays after half of the time',
  other.ms >= 7000 && other.ms < 10000,
  `${other.ms} ms`,
)
check(
  'the slow one stays in the list',
  other.sourceDetails?.some((d) => d.resolution === 1080),
  JSON.stringify(Object.values(other.failures ?? {})),
)
const waited = await pick('tt9000102', 1080, true)
check(
  'picked, the slow one is waited for',
  waited.ms >= 9500 && waited.got?.size === PICTURE[1080],
  `${waited.ms} ms`,
)
console.log('case 3: a file being prepared')
await start('tt9000103', 1080)
const prep = await pick('tt9000103', 720, false)
check(
  'it says preparing',
  prep.reasons.join() === 'preparing',
  prep.reasons.join(),
)
const legacy = await through('tt9000103', {
  exactQuality: 720,
  anyAudio: true,
  step: undefined,
  quality: 720,
})
check(
  'without steps it is a 409, with no address',
  legacy.status === 409 && !legacy.url,
)
await ask('http://localhost:5181/casos/preparado')
const done = await pick(
  'tt9000103',
  720,
  true,
  'tt9000103, 720p picked once prepared',
)
check('once prepared it plays', done.got?.size === PICTURE[720])
console.log('case 4: refused copies')
await start('tt9000104', 1080)
const refused = await pick('tt9000104', 720, false)
check(
  'each copy says why, and none opens',
  refused.reasons.join() === 'file_restricted,no_source',
  refused.reasons.join(),
)
// Not followed: what the app does with it is only seen on a device.
const after = await through('tt9000104', {
  exactQuality: 720,
  anyAudio: true,
  failedFiles: refused.failedFiles,
  from: refused.from,
})
console.log(
  `  once no 720p is left, one more request is answered with ${after.url ? `the ${heightOf(after, after.fileId)}p, named so in its list` : (after.advance?.reason ?? after.error)}`,
)
console.log('case 5: a lost connection')
const paced = await start('tt9000105', 1080)
const cut = ask(paced.url).then(
  (r) =>
    r.bytes.length < Number(r.headers['content-length']) ? 'cut' : 'whole',
  (e) => `cut: ${e.code}`,
)
await new Promise((r) => setTimeout(r, 2500))
await ask('http://localhost:5181/casos/cair')
check('the clip in play is cut', (await cut).startsWith('cut'), await cut)
const lost = await pick(
  'tt9000105',
  720,
  false,
  'tt9000105, 720p picked with the connection lost',
)
check(
  'the site answers, and the clip does not come',
  lost.got?.sent === false,
  lost.got?.error,
)
await ask('http://localhost:5181/casos/voltar')
const back = await pick(
  'tt9000105',
  720,
  true,
  'tt9000105, 720p picked once it is back',
)
check('and then it plays', back.got?.size === PICTURE[720])
console.log('case 6: another quality at once, for the second player')
await start('tt9000201', 1080)
const next = await pick('tt9000201', 720, true)
check(
  '720p with no wait',
  next.ms < 3000 && next.got?.size === PICTURE[720],
  `${next.ms} ms`,
)
await closePick()
console.log('the record of the clips')
const { requests, clips } = await record()
check(
  'it has the title of a case',
  requests.some(
    (one) =>
      one.title === 'O Farol de Areia' && !Number.isNaN(Date.parse(one.time)),
  ),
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
