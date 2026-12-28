// Asks the fixture server as the app on a device does: Host and Origin
// localhost:5182, through a forwarder that stands for `adb reverse`, and every
// address that comes back followed the same way. No app, device or emulator.
//   node as-device.mjs <address of the forwarder> <host site port> <host google port>
import { request } from 'node:http'
// The product's own rule for what may take the place of the film in play after a
// pick: the bundle has it. RULE_OFF=1 proves that this check can fail.
const root = process.env.FINDER_ROOT
  ? new URL(`file://${process.env.FINDER_ROOT}/`)
  : new URL('../', import.meta.url)
const shared = (file) => import(new URL(`packages/finder/${file}`, root))
const { pickTold } = await shared('player-pick.ts')
const { replacesFilm, wellKnown } = await shared('quality-list.ts')
/** Whether `opened` takes the place of the film in `playing`, for one who picked
 * `picked` and asks for `wanted`. */
const mayTakeOver = (picked, opened, playing, wanted) =>
  Boolean(process.env.RULE_OFF) ||
  replacesFilm({ picked, languages: [wanted] }, opened, playing)
const [, , via, sitePort, googlePort] = process.argv
const SITE = 'http://localhost:5182'
let bad = 0
const check = (what, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`)
  if (!ok) bad++
}
/** Each case has its time: one that hangs ends the check, and says which. */
let limit
function beginCase(name, minutes = 3) {
  clearTimeout(limit)
  console.log(name)
  limit = setTimeout(() => {
    console.log(`FAIL ${name}: not over in ${minutes} min`)
    process.exit(1)
  }, minutes * 60_000)
}
beginCase('the start')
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
/** An app from before: it does not say whether the row of a quality was marked
 * (`marksAudio`), nor that it can wait for a download. */
let older = false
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
      unsure: r.advance.unsure,
      unknown: r.advance.unknown,
    },
    failures: r.failures && Object.values(r.failures),
    skipped: r.skipped,
    remaining: r.remaining,
    list: r.sourceDetails?.map((d) => d.resolution),
  })
// What the app reads as it opens, and never what this check would like: her order of
// languages, and how long each film is.
const people = await ask(`${SITE}/api/tv/perfis`, {
  headers: { authorization: `Bearer ${token}` },
})
const served = JSON.stringify(people.json())
const hers = findProfile(people.json())
function findProfile(value) {
  if (!value || typeof value !== 'object') return undefined
  if (
    value.slug === 'bruno' ||
    value.person === 'bruno' ||
    value.id === 'bruno'
  )
    if (value.playbackProfile) return value.playbackProfile
  for (const inner of Object.values(value)) {
    const found = findProfile(inner)
    if (found) return found
  }
  return undefined
}
check(
  'the profile of Bruno is served',
  Boolean(hers),
  hers ? '' : served.slice(0, 300),
)
base.audio = hers.audioLanguages[0]
console.log(
  `  his languages: ${hers.audioLanguages}; only these: ${hers.onlyAudioLanguages}; up to: ${hers.maxResolution || 'any'}`,
)
check('no language but his is left out', hers.onlyAudioLanguages === false)
check('no quality is left out', !hers.maxResolution)
const person = {
  household: 'casa-do-bruno',
  person: 'bruno',
  attendees: ['bruno'],
}
/** The language the app asks for first in a title: the title's own, where the
 * profile says so. */
const firstOf = (page) =>
  hers.audioLanguages
    .flatMap((one) =>
      one === 'original'
        ? (page.about?.originalLanguages ?? []).map(({ code }) => code)
        : [one],
    )
    .at(0)
/** The seconds a WebM says it lasts: Duration, in its default steps of 1 ms. */
const secondsOf = (bytes) => {
  const at = bytes.indexOf(Buffer.from([0x44, 0x89, 0x88]))
  return at < 0 ? 0 : bytes.readDoubleBE(at + 3) / 1000
}
/** `notAsLongAs` of PlayerDetails.kt, by which the app leaves a file for another:
 * FailureReportTest.kt has the same lengths. */
const notAsLongAs = (minutes, seconds) => {
  const film = minutes * 60
  return seconds > 0 && film > 0 && (seconds < film * 0.6 || seconds > film * 2)
}
const minutesOf = (label) => {
  const [, h, m, alone] = /^(?:(\d+)h(\d{2})|(\d+)min)$/.exec(label ?? '') ?? []
  return alone ? Number(alone) : h ? Number(h) * 60 + Number(m) : undefined
}
// The packets of a WebM: track, time in ms, size and whether it is a key frame; and where each ends in the file.
function readWebm(bytes) {
  const packets = []
  const vint = (at, keep) => {
    let n = 1,
      mask = 0x80
    while (n <= 8 && !(bytes[at] & mask)) {
      n++
      mask >>= 1
    }
    let value = keep ? bytes[at] : bytes[at] & (mask - 1),
      all = !keep && value === mask - 1
    for (let i = 1; i < n; i++) {
      value = value * 256 + bytes[at + i]
      all &&= bytes[at + i] === 255
    }
    return { n, value: all ? Infinity : value }
  }
  let cluster = 0
  const walk = (from, to) => {
    for (let at = from; at < to;) {
      const id = vint(at, true)
      const size = vint(at + id.n, false)
      const body = at + id.n + size.n
      const end = Math.min(body + size.value, to)
      if ([0x18538067, 0x1f43b675, 0xa0].includes(id.value)) walk(body, end)
      else if (id.value === 0xe7) {
        cluster = 0
        for (let i = body; i < end; i++) cluster = cluster * 256 + bytes[i]
      } else if (id.value === 0xa3 || id.value === 0xa1) {
        const track = vint(body, false)
        const p = body + track.n
        packets.push({
          track: track.value,
          ms: cluster + bytes.readInt16BE(p),
          size: end - p - 3,
          key: Boolean(bytes[p + 2] & 0x80),
          end,
        })
      }
      at = end
    }
  }
  walk(0, bytes.length)
  return packets
}
const lasts = []
for (const [path, { quality, voices }] of Object.entries(
  (await ask('http://localhost:5181/casos/pedidos')).json().clips,
)) {
  const { bytes } = await ask('http://localhost:5181' + path)
  lasts.push(secondsOf(bytes))
  const film = readWebm(bytes).filter(({ track }) => track === 1)
  const gaps = film.slice(1).map((one, i) => one.ms - film[i].ms)
  const rate = film.length / secondsOf(bytes)
  const name = `the clip of ${quality} in ${voices}`
  // The app leaves a film that draws under 5 frames a second (PictureCheck.kt), and
  // tells of one that draws under 12 (StutterWatch.kt).
  check(
    `${name} draws as a film does`,
    rate >= 20 && Math.max(...gaps) < 100,
    `${rate.toFixed(1)} frames a second, at most ${Math.max(...gaps)} ms apart`,
  )
  // A frame that says nothing new is some 47 bytes: the workflow decodes them all.
  const least = Math.min(...film.map(({ size }) => size))
  check(`${name} moves in every frame`, least > 100, `at least ${least} bytes`)
}
check(
  'every clip says how long it is',
  lasts.length === 4 && lasts.every((s) => s > 0),
  `${lasts} s`,
)
for (const film of [...cases.map((one) => one.film), 'tt9000302']) {
  const page = await api('titulo', token, { ...person, film })
  const play = await api('resolver', token, {
    ...base,
    play: crypto.randomUUID(),
    film,
    details: true,
    waits: true,
    pressed: true,
    list: true,
  })
  const said = {
    'the page': page.header?.runtimeMinutes,
    Detalhes: minutesOf(
      page.about?.ficha?.find(({ label }) => label === 'Duração')?.value,
    ),
    'the play': minutesOf(play.details?.duration),
  }
  for (const [where, minutes] of Object.entries(said))
    if (minutes !== undefined || where !== 'the play')
      check(
        `${page.title}: ${where} has a length that its clips have`,
        minutes > 0 && lasts.every((s) => !notAsLongAs(minutes, s)),
        `${minutes} min, clips of ${lasts} s`,
      )
  if (['tt9000201', 'tt9000202', 'tt9000203'].includes(film))
    check(
      `${page.title}: Portuguese is what the app asks for first`,
      firstOf(page)?.startsWith('pt'),
      `${firstOf(page)}`,
    )
}
const { shelves } = await api('prateleiras', token, person)
// A series has the time of an episode there, and the app does not go by it.
const onShelves = shelves
  .flatMap(({ films }) => films)
  .filter(
    (one) => one.runtimeMinutes && one.kind !== 'show' && one.kind !== 'series',
  )
check(
  'so has every film of the shelves',
  onShelves.length > 0 &&
    onShelves.every((one) =>
      lasts.every((s) => !notAsLongAs(one.runtimeMinutes, s)),
    ),
  onShelves
    .filter((one) => notAsLongAs(one.runtimeMinutes, 60))
    .map(
      (one) =>
        `${one.title} ${one.runtimeMinutes} ${JSON.stringify(Object.keys(one))} ${one.kind}`,
    )
    .join(', ') || `${onShelves.length} films`,
)
const heightOf = (r, id) =>
  r.sourceDetails?.find((d) => d.fileId === id)?.resolution
async function through(film, body = {}) {
  const r = await api('resolver', token, {
    ...base,
    play: crypto.randomUUID(),
    film,
    // It knows how to wait for a download, and she pressed for this file.
    ...(!older && { waits: true, pressed: true }),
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
/** The languages a WebM says of its sounds. */
const voicesOf = (bytes) =>
  [...bytes.toString('latin1').matchAll(/\x22\xb5\x9c\x83(por|eng)/g)]
    .map(([, code]) => ({ por: 'pt', eng: 'en' })[code])
    .join('+')
const PICTURE = { 1080: '1920x800', 720: '1280x534', 480: '854x356' }
const record = async () =>
  (await ask('http://localhost:5181/casos/pedidos')).json()
/** What she asked for last. Every clip asked for until the next thing she asks
 * for is of its quality and has its `voice`: another one there is one that plays
 * unsaid. */
let open
async function closePick() {
  if (!open) return
  const { what, height, plays, voice, from } = open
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
  check(
    `${what}: no clip without its voice, ${voice}`,
    told.every((one) => one.voices.split('+').includes(voice)),
  )
  if (voice === 'pt')
    check(
      `${what}: no clip in English alone`,
      told.every((one) => one.voices !== 'en'),
    )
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
async function begin(what, height, plays, voice = 'pt') {
  await closePick()
  open = { what, height, plays, voice, from: (await record()).requests.length }
}
/** Asks for the whole clip, as the player does. */
const follow = (url) =>
  ask(url, { headers: { range: 'bytes=0-' } }).then(
    (r) => ({ sent: r.status === 206, size: sizeOf(r.bytes) }),
    (error) => ({ sent: false, error: error.code }),
  )

/** How much of a clip comes in `ms`; -1 when it does not even answer. */
const bytesIn = (address, ms) =>
  new Promise((resolve) => {
    const { port, host, pathname } = new URL(address)
    let bytes = -1
    const out = request({ host: via, port, path: pathname, headers: { host } })
    out.on('response', (reply) => {
      bytes = 0
      reply.on('data', (part) => (bytes += part.length))
      reply.on('error', () => {})
    })
    out.on('error', () => {})
    out.end()
    setTimeout(() => {
      out.destroy()
      resolve(bytes)
    }, ms)
  })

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

/** What a request says of a quality picked in this play, and of one kept from an
 * earlier play. */
const PICKED = (height) => ({
  exactQuality: height,
  anyAudio: true,
  ...(!older && { marksAudio: true }),
})
const KEPT = (height) => ({ exactQuality: height })

/** What a player does with a clip it is offered. Over a film that plays, the
 * product's rule says whether it may take its place: if not, the film stays.
 * Any other is asked for, whatever it is, and `closePick` finds in the record
 * one that may not play. The language `wanted` comes first, and inside it a
 * higher one than her pick only once nothing at the pick or below it is left. */
async function offered(r, asked, playing, failedFiles, wanted = 'pt-BR') {
  const opened = heightOf(r, r.fileId)
  const told = (stage) =>
    pickTold(
      {
        kind: 'quality',
        asked: { quality: asked },
        playing: { quality: playing },
      },
      stage,
      { quality: opened },
    )
  const listed = r.sourceDetails ?? []
  const film = listed.find((d) => d.resolution === playing)
  if (
    asked &&
    playing &&
    !mayTakeOver(
      asked,
      listed.find((d) => d.fileId === r.fileId),
      film ?? { resolution: playing, audio: ['pt-BR'] },
      wanted,
    )
  ) {
    const { notice } = told('failed')
    console.log(
      `  the player's rule keeps the film: the ${opened}p does not take its place. "${notice}"`,
    )
    // As the players do, it leaves out this file and every one that may never
    // take the film's place, and asks again while one that may is left.
    const takes = (d) => mayTakeOver(asked, d, film, wanted)
    const passed = listed.filter((d) => d !== film && wellKnown(d) && !takes(d))
    const out = [r.fileId, ...passed.map((d) => d.fileId)]
    const left = listed.some(
      (d) =>
        !d.unplayable &&
        ![...failedFiles, ...out].includes(d.fileId) &&
        takes(d),
    )
    return { opened, kept: true, notice, out, left }
  }
  const has = (d) => d?.audio?.includes(wanted)
  const rest = (r.sourceDetails ?? []).filter(
    (d) => !failedFiles.includes(d.fileId),
  )
  const mine = has(rest.find((d) => d.fileId === r.fileId))
  if (wanted)
    check(
      `the ${opened}p is in ${wanted}, or nothing in it is left`,
      mine || !rest.some(has),
    )
  const left = rest.some((d) => d.resolution <= asked && (!mine || has(d)))
  if (asked && opened > asked)
    check(
      `the ${opened}p comes only once nothing at ${asked}p or below is left`,
      !left,
    )
  const got = await follow(r.url)
  check(
    `the ${opened}p of the answer is named what it is`,
    !got.sent || got.size === PICTURE[opened],
    got.size,
  )
  const { notice, button } = asked ? told('changed') : {}
  if (asked) console.log(`  "${notice}" [${button}]`)
  return { opened, got, notice, button }
}

/** Asks as a player does, again after each copy that fails, until a clip is
 * offered or nothing is. */
async function askOn(
  film,
  said,
  { asked, playing, wanted, failed = [], from = 0, blocked = [] } = {},
) {
  const failedFiles = [...failed],
    out = [...blocked],
    reasons = []
  const began = Date.now()
  let links = [],
    preparing = false,
    last
  const state = (more) => ({
    last,
    ms: Date.now() - began,
    reasons,
    failedFiles,
    blocked: out,
    from,
    ...more,
  })
  for (let i = 0; i < 8; i++) {
    last = await through(film, {
      ...said,
      failedFiles,
      blocked: out,
      from,
      links,
      ...(preparing && failedFiles.length === 1 && { preparingOnly: true }),
    })
    const ms = Date.now() - began
    if (last.url) {
      const got = await offered(last, asked, playing, failedFiles, wanted)
      if (!got.left) return { ...state(got), ms }
      const fresh = got.out.filter((id) => !failedFiles.includes(id))
      check('each one it passes by is passed by once', fresh.length > 0)
      failedFiles.push(...fresh)
      from = 0
      links = []
      continue
    }
    const reason = last.advance?.reason ?? last.error
    check(
      'an answer with no address says why',
      Boolean(reason) && !last.torrent,
      `${last.status} ${reason}`,
    )
    reasons.push(reason)
    if (!last.advance?.fileId) return state()
    // It is waited for: a player asks the same again, and leaves out nothing.
    if (reason === 'preparing' && last.advance.remaining === 0)
      return state({ waits: last.advance })
    failedFiles.push(last.advance.fileId)
    if (reason === 'file_restricted') out.push(last.advance.fileId)
    preparing ||= reason === 'preparing'
    from = last.advance.next ?? from
    links = last.advance.links ?? links
    if (!last.advance.remaining) return state()
  }
  check('the requests end', false)
  return state()
}
/** The requests a player may still send once nothing opened. */
async function further(
  film,
  asked,
  playing,
  { failedFiles, blocked, from },
  more = {},
  wanted = 'pt-BR',
) {
  for (const again of [{}, { from: 0 }]) {
    const r = await through(film, {
      ...PICKED(asked),
      ...more,
      failedFiles,
      blocked,
      from,
      ...again,
    })
    if (r.url) await offered(r, asked, playing, failedFiles, wanted)
  }
}
/** A pick of `asked` in this play, over the film in `playing` or, with none,
 * while the title opens. Only clips of `opens` may be asked for after it, and
 * with none it opens nothing. `voice` is one picked by hand, a hard limit, which
 * the app and Cast also ask for in the place of the preferred one (`asks`), and
 * `row` the language of a row marked as only in it, which goes in the place of
 * the one asked for. With `only`, no language but hers is allowed. */
async function pick(
  film,
  asked,
  opens,
  {
    playing,
    ceiling,
    voice,
    asks,
    row,
    only,
    what = `${film}, ${asked}p picked`,
  } = {},
) {
  const wanted = row ?? voice ?? 'pt-BR'
  await begin(what, opens ?? asked, opens !== undefined, wanted.slice(0, 2))
  const more = {
    ...(ceiling && { maxResolution: ceiling }),
    ...(voice && { requestedAudio: voice }),
    ...(asks && { audio: asks }),
    ...(row && !older && { audio: row }),
    ...(only && !voice && { acceptedAudio: [...(row ? [row] : []), 'pt-BR'] }),
  }
  const done = await askOn(
    film,
    { ...PICKED(asked), ...more },
    { asked, playing, wanted },
  )
  if (!done.got && !done.waits)
    await further(film, asked, playing, done, more, wanted)
  return done
}
/** The same on Cast: each copy of the list by its id, and nothing more. */
async function castPick(film, height, listed) {
  await begin(`${film}, ${height}p picked on Cast`, height, false)
  const reasons = []
  for (const { next, fileId } of listed.filter(
    (d) => d.resolution === height,
  )) {
    const r = await through(film, {
      step: undefined,
      blocked: undefined,
      links: undefined,
      manual: true,
      from: next - 1,
      expectedFile: fileId,
    })
    if (r.url) await follow(r.url)
    reasons.push(`${r.status} ${r.error}`)
  }
  return reasons.join()
}
/** What Cast asks once the file it picked breaks: with no steps, so one answer
 * brings what plays next. */
async function castGoesOn(film, asked, failedFiles, more = {}) {
  const r = await through(film, {
    step: undefined,
    blocked: undefined,
    links: undefined,
    from: 0,
    ...PICKED(asked),
    failedFiles,
    ...more,
  })
  return r.url
    ? offered(r, asked, undefined, failedFiles, more.requestedAudio)
    : { why: `${r.status} ${r.error}` }
}
/** The same request again, as a player that waits sends it: `kept` is what it
 * knew when the wait began. */
const lookAgain = (film, said, { failedFiles, blocked, from, waits }) =>
  through(film, {
    ...said,
    failedFiles,
    blocked,
    from,
    pressed: waits?.fileId,
  })
const isWaiting = (r, { waits }) =>
  r.status === 202 &&
  !r.url &&
  r.advance?.reason === 'preparing' &&
  r.advance.remaining === 0 &&
  r.advance.fileId === waits?.fileId
/** Looks every 10 s, as the players do, until `over` holds. */
async function waitUntil(film, said, kept, over, most) {
  const began = Date.now()
  for (;;) {
    const r = await lookAgain(film, said, kept)
    const ms = Date.now() - began
    if (over(r) || ms > most) return { r, ms }
    await pause(10_000)
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const tellServer = (what) => ask(`http://localhost:5181/casos/${what}`)
/** The film that played before a pick that failed is still there. */
async function filmGoesOn(film, height, url) {
  await begin(`${film}, the film after the pick that failed`, height, true)
  check(
    `${film}: the film's own clip still streams`,
    (await follow(url)).size === PICTURE[height],
  )
}
const plays = (done, height) =>
  done.opened === height && done.got?.size === PICTURE[height]
const over = { playing: 1080 }

const p101 = await start('tt9000101', 1080)
const part = await ask(p101.url, { headers: { range: 'bytes=100-1099' } })
check(
  'the clip streams by range',
  part.status === 206 &&
    part.bytes.length === 1000 &&
    part.headers['content-range'].startsWith('bytes 100-1099/'),
  p101.url,
)
beginCase('case 1: an exact quality whose only copy is slow')
const slow = await pick('tt9000101', 720, 720, over)
check(
  'it is waited for',
  plays(slow, 720) && slow.ms >= 9500 && slow.ms < 15000,
  `${slow.ms} ms ${slow.got?.size}`,
)
beginCase('case 2: a slow copy with a good alternative')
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
const waited = await pick('tt9000102', 1080, 1080, { playing: 720 })
check(
  'picked, the slow one is waited for',
  plays(waited, 1080) && waited.ms >= 9500,
  `${waited.ms} ms`,
)
beginCase('case 3: a file being prepared')
const film3 = await start('tt9000103', 1080)
const prep = await pick('tt9000103', 720, undefined, over)
check(
  'it is waited for by its id, and nothing takes its place',
  prep.reasons.join() === 'preparing' && Boolean(prep.waits?.fileId),
  `${prep.reasons}`,
)
check(
  'the same on the next look',
  isWaiting(await lookAgain('tt9000103', PICKED(720), prep), prep),
)
const castPrep = await castPick('tt9000103', 720, film3.sourceDetails)
check('and so on Cast', castPrep === '409 preparing', castPrep)
await filmGoesOn('tt9000103', 1080, film3.url)
await tellServer('preparado')
check(
  'once prepared it plays',
  plays(
    await pick('tt9000103', 720, 720, {
      ...over,
      what: 'tt9000103, 720p picked once prepared',
    }),
    720,
  ),
)
beginCase('case 4: refused copies, and only the 1080p is left')
const film4 = await start('tt9000104', 1080)
const refused = await pick('tt9000104', 720, undefined, {
  ...over,
  what: 'tt9000104, 720p picked over the film',
})
check(
  'each copy says why, and the film stays',
  refused.reasons.join() === 'file_restricted,no_source' && refused.kept,
  `${refused.reasons}`,
)
check(
  'the notice of the player',
  refused.notice === '720p não abriu. Continua em 1080p.',
  refused.notice,
)
const castRefused = await castPick('tt9000104', 720, film4.sourceDetails)
check(
  'and so on Cast',
  castRefused === '451 file_restricted,404 no_source',
  castRefused,
)
await filmGoesOn('tt9000104', 1080, film4.url)
check(
  '1080p opens once she picks it',
  plays(await pick('tt9000104', 1080, 1080), 1080),
)
const up = await pick('tt9000104', 720, 1080, {
  what: 'tt9000104, 720p picked while the title opens',
})
check(
  'every 720p was tried first, and then the 1080p plays',
  up.reasons.join() === 'file_restricted,no_source' && plays(up, 1080),
  `${up.reasons} ${up.opened}p`,
)
check(
  'the notice and the button say so',
  /720p.*1080p/.test(up.notice) && up.button === '1080p',
  `"${up.notice}" [${up.button}]`,
)
await ask('http://localhost:5181/casos/devagar')
const late = await pick('tt9000104', 720, 1080, {
  what: 'tt9000104, 720p picked while the title opens little by little',
})
check(
  'with every link slow it is waited for',
  plays(late, 1080) && late.ms >= 9500,
  `${late.ms} ms`,
)
await ask('http://localhost:5181/casos/depressa')
const low = await pick('tt9000104', 720, undefined, {
  ceiling: 720,
  what: 'tt9000104, 720p picked with Ajustes up to 720p',
})
check(
  'with that limit the 1080p is never given',
  !low.got &&
    low.last.sourceDetails?.every((d) => d.resolution <= 720) !== false,
  `${low.last.status} ${low.last.error ?? low.last.advance?.reason}`,
)
await begin('tt9000104, 720p kept from an earlier play', 1080, true)
check(
  'a quality kept from an earlier play goes up, as today',
  plays(await askOn('tt9000104', KEPT(720)), 1080),
)
beginCase('case 5: a lost connection')
const paced = await start('tt9000105', 1080)
const cut = ask(paced.url).then(
  (r) =>
    r.bytes.length < Number(r.headers['content-length']) ? 'cut' : 'whole',
  (e) => `cut: ${e.code}`,
)
await new Promise((r) => setTimeout(r, 2500))
await ask('http://localhost:5181/casos/cair')
check('the clip in play is cut', (await cut).startsWith('cut'), await cut)
const lost = await pick('tt9000105', 720, undefined, {
  ...over,
  what: 'tt9000105, 720p picked with the connection lost',
})
check(
  'the site answers with the 720p, and the clip does not come',
  lost.opened === 720 && lost.got?.sent === false,
  lost.got?.error,
)
await ask('http://localhost:5181/casos/voltar')
check(
  'and then it plays',
  plays(
    await pick('tt9000105', 720, 720, {
      ...over,
      what: 'tt9000105, 720p picked once it is back',
    }),
    720,
  ),
)
beginCase('case 6: another quality at once, for the second player')
await start('tt9000302', 1080)
const next = await pick('tt9000302', 720, 720, over)
check('720p with no wait', plays(next, 720) && next.ms < 3000, `${next.ms} ms`)
beginCase('case 7: refused copies, and a lower one is left')
await start('tt9000106', 1080)
for (const [when, options] of [
  ['over the film', over],
  ['while the title opens', {}],
]) {
  const down = await pick('tt9000106', 720, 480, {
    ...options,
    what: `tt9000106, 720p picked ${when}`,
  })
  check(
    'every 720p was tried first, and then the 480p plays',
    down.reasons.join() === 'file_restricted,no_source' && plays(down, 480),
    `${down.reasons} ${down.opened}p`,
  )
  check(
    'the notice and the button say so',
    /720p.*480p/.test(down.notice) && down.button === '480p',
    `"${down.notice}" [${down.button}]`,
  )
}
beginCase('case 8: the quality picked breaks later')
const brokenAt = (done) => ({
  failed: [...done.failedFiles, done.last.fileId],
  blocked: done.blocked,
  from: done.last.next,
})
const opening = await pick('tt9000302', 720, 720, {
  what: 'tt9000302, 720p picked while the title opens',
})
await begin(
  'tt9000302, that 720p breaks, and only the 1080p is left',
  1080,
  true,
)
check(
  'the 1080p plays',
  plays(
    await askOn('tt9000302', PICKED(720), { asked: 720, ...brokenAt(opening) }),
    1080,
  ),
)
const tall = await pick('tt9000302', 1080, 1080)
await begin('tt9000302, that 1080p breaks, and the 720p is left', 720, true)
check(
  'the 720p plays',
  plays(
    await askOn('tt9000302', PICKED(1080), { asked: 1080, ...brokenAt(tall) }),
    720,
  ),
)
beginCase('case 9: two languages in the list')
const NIGHT = 'tt9000203'
const night = await start(NIGHT, 1080)
const listed = night.sourceDetails?.map(
  (d) => `${d.resolution} ${d.audio?.join('+')}`,
)
check(
  'the 480p is only in English, and the others only in Portuguese',
  listed?.sort().join() === '1080 pt-BR,480 en,720 pt-BR',
  listed?.join(),
)
const ptFirst = await pick(NIGHT, 720, 1080, {
  what: `${NIGHT}, 720p picked while the title opens`,
})
check(
  'after the 720p, the 1080p in Portuguese goes before the 480p in English',
  plays(ptFirst, 1080),
  `${ptFirst.opened}p`,
)
const kept = await pick(NIGHT, 720, undefined, {
  ...over,
  what: `${NIGHT}, 720p picked over the film`,
})
check('over the film, it stays', kept.kept === true, `${kept.opened}p`)
await filmGoesOn(NIGHT, 1080, night.url)
const back = await pick(NIGHT, 720, 1080, {
  playing: 480,
  what: `${NIGHT}, 720p picked over the 480p in English`,
})
check(
  'over a film in English, the 1080p in Portuguese takes its place',
  plays(back, 1080),
  `${back.opened}p`,
)
await begin(`${NIGHT}, with nothing in Portuguese left`, 480, true, 'en')
const portuguese = night.sourceDetails
  .filter((d) => d.audio?.includes('pt-BR'))
  .map((d) => d.fileId)
const english = await askOn(NIGHT, PICKED(720), {
  asked: 720,
  failed: portuguese,
})
check(
  'then the 480p in English plays',
  plays(english, 480),
  `${english.opened}p`,
)
const row = await pick(NIGHT, 480, 480, {
  row: 'en',
  only: true,
  what: `${NIGHT}, the row of 480p, marked as only in English`,
})
check('the marked row plays English', plays(row, 480), `${row.opened}p`)
await start(NIGHT, 1080)
await begin(`${NIGHT}, the next playback, with the 480p kept`, 1080, true)
const again = await askOn(NIGHT, KEPT(480))
check('it is in Portuguese again', plays(again, 1080), `${again.opened}p`)
await begin(
  `${NIGHT}, only Portuguese allowed, and none of it left`,
  720,
  false,
)
const alone = await askOn(
  NIGHT,
  { ...PICKED(720), acceptedAudio: ['pt-BR'] },
  { asked: 720, failed: portuguese },
)
check(
  'English does not play by itself',
  !alone.got && alone.reasons.length > 0,
  `${alone.opened ?? 'nothing'} ${alone.reasons}`,
)
await begin(
  `${NIGHT}, a file named by its id after the pick failed`,
  1080,
  true,
)
const known = night.sourceDetails.find((d) => d.resolution === 1080)
const named = await through(NIGHT, {
  ...PICKED(720),
  step: undefined,
  manual: true,
  from: known.next - 1,
  expectedFile: known.fileId,
  failedFiles: portuguese.filter((id) => id !== known.fileId),
})
check(
  'the file that was named opens',
  heightOf(named, named.fileId ?? known.fileId) === 1080 &&
    (await follow(named.url)).sent,
)
console.log('the same on Cast')
const castNight = await castPick(NIGHT, 720, night.sourceDetails)
check('the 720p is refused', castNight === '451 file_restricted', castNight)
await begin(`${NIGHT} on Cast, the 720p failed`, 1080, true)
const castNext = await castGoesOn(
  NIGHT,
  720,
  portuguese.filter((id) => id !== known.fileId),
)
check(
  'Portuguese goes up before English',
  plays(castNext, 1080),
  castNext.why ?? `${castNext.opened}p`,
)
await begin(`${NIGHT} on Cast, nothing in Portuguese left`, 480, true, 'en')
const castLast = await castGoesOn(NIGHT, 720, portuguese)
check(
  'then English plays',
  plays(castLast, 480),
  castLast.why ?? `${castLast.opened}p`,
)
await begin('tt9000106 on Cast, both 720p failed', 480, true)
const both = (await through('tt9000106')).sourceDetails
  .filter((d) => d.resolution === 720)
  .map((d) => d.fileId)
const castDown = await castGoesOn('tt9000106', 720, both)
check(
  'it goes down',
  plays(castDown, 480),
  castDown.why ?? `${castDown.opened}p`,
)
beginCase('case 10: a voice picked by hand, and then 720p')
for (const [who, en] of [
  ['the web', { voice: 'en' }],
  ['the app', { voice: 'en', asks: 'en' }],
]) {
  const by = `with the English voice, as ${who} asks`
  const same = await pick('tt9000302', 720, 720, {
    ...en,
    what: `tt9000302, 720p picked ${by}`,
  })
  check('it opens, with that voice', plays(same, 720), `${same.opened}p`)
  const lower = await pick('tt9000106', 720, 480, {
    ...en,
    what: `tt9000106, 720p picked ${by}`,
  })
  check('it goes down, with that voice', plays(lower, 480), `${lower.opened}p`)
  const higher = await pick('tt9000104', 720, 1080, {
    ...en,
    what: `tt9000104, 720p picked ${by}`,
  })
  check('it goes up, with that voice', plays(higher, 1080), `${higher.opened}p`)
  await begin(`${NIGHT}, nothing left ${by}`, 480, false, 'en')
  const spent = await askOn(
    NIGHT,
    {
      ...PICKED(720),
      requestedAudio: 'en',
      ...(en.asks && { audio: en.asks }),
    },
    { asked: 720, wanted: 'en', failed: [row.last.fileId] },
  )
  check(
    'no other voice plays, and it says why',
    !spent.got && spent.reasons.length > 0,
    `${spent.opened ?? 'nothing'} ${spent.reasons}`,
  )
}
console.log('the same on Cast')
const onCast = { requestedAudio: 'en', audio: 'en' }
await begin(
  'tt9000106 on Cast, both 720p failed, English voice',
  480,
  true,
  'en',
)
const castVoice = await castGoesOn('tt9000106', 720, both, onCast)
check(
  'it goes down, with that voice',
  plays(castVoice, 480),
  castVoice.why ?? `${castVoice.opened}p`,
)
await begin(`${NIGHT} on Cast, nothing left in English`, 480, false, 'en')
const castSpent = await castGoesOn(NIGHT, 720, [row.last.fileId], onCast)
check(
  'no other voice plays',
  castSpent.why === '404 no_source',
  castSpent.why ?? `${castSpent.opened}p`,
)
const BRIDGE = 'tt9000201'
const TRAM = 'tt9000202'
beginCase('case 12: her language has to be downloaded, and English is ready')
await tellServer('baixar')
await begin(`${BRIDGE} in Automática, while it downloads`, 1080, false)
const first12 = await askOn(BRIDGE, {})
const rows = first12.last.sourceDetails?.map(
  (d) => `${d.resolution} ${d.audio?.join('+')}${d.toFetch ? ' to fetch' : ''}`,
)
check(
  'the list says which one has to be downloaded',
  rows?.join() === '1080 pt-BR to fetch,480 en',
  rows?.join(),
)
check(
  'the Portuguese one is waited for, and English does not start',
  Boolean(first12.waits?.fileId) &&
    heightOf(first12.last, first12.waits.fileId) === 1080,
)
await pause(3000)
const second12 = await lookAgain(BRIDGE, {}, first12)
check(
  'it goes on, and the service says how',
  isWaiting(second12, first12) && !second12.advance.unsure,
)
const castWaits = await through(BRIDGE, { step: undefined })
check(
  'the page of a TV and Cast wait too, and are told for what',
  castWaits.status === 409 &&
    castWaits.error === 'preparing' &&
    castWaits.fileId === first12.waits?.fileId &&
    !castWaits.url,
  `${castWaits.status} ${castWaits.error}`,
)
const spoken = await through(BRIDGE, { requestedAudio: 'pt-BR' })
check('a voice picked by hand waits for it too', isWaiting(spoken, first12))
await tellServer('preparado')
await begin(`${BRIDGE}, once it is there`, 1080, true)
const there = await lookAgain(BRIDGE, {}, first12)
check(
  'the Portuguese one plays by itself',
  heightOf(there, there.fileId) === 1080 && (await follow(there.url)).sent,
)
beginCase('case 13: a quality picked over a film has to be downloaded')
await tellServer('baixar')
const tram = await start(TRAM, 720)
const wait13 = await pick(TRAM, 1080, undefined, {
  playing: 720,
  what: `${TRAM}, 1080p picked over the film, while it downloads`,
})
check(
  'it is waited for, and nothing takes its place',
  wait13.reasons.join() === 'preparing' && Boolean(wait13.waits?.fileId),
  `${wait13.reasons}`,
)
await filmGoesOn(TRAM, 720, tram.url)
await begin(
  `${TRAM}, the 720p breaks, and 1080p has to be downloaded`,
  1080,
  false,
)
const broken13 = await askOn(TRAM, PICKED(720), {
  asked: 720,
  failed: [tram.fileId],
})
check(
  'Portuguese is waited for before English has its turn',
  broken13.waits?.fileId === wait13.waits?.fileId,
  broken13.opened && `${broken13.opened}p`,
)
await tellServer('preparado')
await begin(`${TRAM}, the 1080p is there`, 1080, true)
const ready13 = await lookAgain(TRAM, PICKED(1080), wait13)
check(
  'it takes the place of the film',
  heightOf(ready13, ready13.fileId) === 1080 &&
    (await follow(ready13.url)).sent,
)
const RIVER = 'tt9000303'
beginCase('case 14: a copy that is ready goes before one to download')
await tellServer('baixar')
const film14 = await start(RIVER, 1080)
const held = await pick(RIVER, 720, 720, over)
const rows14 = held.last.sourceDetails?.filter((d) => d.resolution === 720)
check(
  'two 720p are listed, and one has to be downloaded',
  rows14
    ?.map((d) => Boolean(d.toFetch))
    .sort()
    .join() === 'false,true',
)
check(
  'the held 720p plays, with no wait',
  plays(held, 720) &&
    held.ms < 3000 &&
    !rows14.find((d) => d.fileId === held.last.fileId).toFetch,
)
beginCase('case 16: a 720p with no picture, and a 480p is left')
await tellServer('calar')
await begin(`${RIVER}, a 720p that sends nothing`, 720, false)
const dumb = await through(RIVER, PICKED(720))
check(
  'its clip answers, and none of its film comes',
  heightOf(dumb, dumb.fileId) === 720 && (await bytesIn(dumb.url, 3000)) === 0,
)
await begin(`${RIVER}, after the 720p with no picture`, 480, true)
check(
  'the 480p in Portuguese has its turn',
  plays(
    await askOn(RIVER, PICKED(720), {
      asked: 720,
      playing: 1080,
      failed: [dumb.fileId],
    }),
    480,
  ),
)
await tellServer('voltar')
await filmGoesOn(RIVER, 1080, film14.url)
beginCase('case 17: the height that played last is a hint inside her language')
// What the app sends when she comes back to a title that ended in 480p by itself.
const comesBack = async (film) => {
  const listed = (await through(film)).sourceDetails
  const last = listed.find((d) => d.resolution === 480)
  const said = {
    resolution: 480,
    pickedQuality: false,
    preferredFile: last.fileId,
  }
  return { r: await through(film, said), last }
}
await tellServer('baixar')
await begin('Ponte Aérea, back after 480p in English', 1080, false)
const { r: back17 } = await comesBack(BRIDGE)
check(
  'the Portuguese one is prepared, and English does not play',
  back17.status === 202 &&
    !back17.url &&
    back17.advance?.reason === 'preparing' &&
    back17.sourceDetails
      ?.find((d) => d.fileId === back17.advance.fileId)
      ?.audio?.includes('pt-BR'),
  say(back17),
)
for (const [film, height, what] of [
  [NIGHT, 1080, 'her 1080p plays'],
  [TRAM, 720, 'her 720p plays'],
  [RIVER, 480, 'the 480p, which has her language, plays as before'],
]) {
  await begin(`${film}, back after 480p`, height, true)
  const { r } = await comesBack(film)
  // The list of before opened a file too: only this one is played.
  const got = r.url ? await follow(r.url) : {}
  check(
    `${film}: ${what}`,
    heightOf(r, r.fileId) === height && got.size === PICTURE[height],
    say(r),
  )
}
if (process.env.LONG) {
  beginCase(
    'case 15: a download that stands still, and one nobody can tell of',
    9,
  )
  await tellServer('baixar')
  await begin(`${BRIDGE}, whose download stands still`, 1080, false)
  const still = await askOn(BRIDGE, {})
  await tellServer('parado')
  const over15 = (r) => !isWaiting(r, still)
  const stopped = await waitUntil(BRIDGE, {}, still, over15, 240_000)
  check(
    'it is left after 3 minutes, and not before',
    stopped.ms >= 175_000 && stopped.ms < 215_000,
    `${stopped.ms} ms`,
  )
  await begin(`${BRIDGE}, after the download was left`, 480, true, 'en')
  let turn = stopped.r
  if (!turn.url)
    turn = await through(BRIDGE, {
      failedFiles: [turn.advance?.fileId],
      from: turn.advance?.next,
    })
  check(
    'then English has its turn',
    heightOf(turn, turn.fileId) === 480 && (await follow(turn.url)).sent,
    say(turn),
  )
  await tellServer('baixar')
  await begin(`${BRIDGE}, whose service says nothing`, 1080, false)
  const silent = await askOn(BRIDGE, {})
  await tellServer('mudo')
  const unsure = await lookAgain(BRIDGE, {}, silent)
  check(
    'a look that tells nothing is told as such, and is no stop',
    isWaiting(unsure, silent) && unsure.advance.unsure === true,
  )
  const asks = await waitUntil(
    BRIDGE,
    {},
    silent,
    (r) => !isWaiting(r, silent) || r.advance.unknown === true,
    180_000,
  )
  check(
    'after 2 minutes she is asked, and nothing else started',
    asks.r.advance?.unknown === true && asks.ms >= 105_000 && asks.ms < 150_000,
    `${asks.ms} ms`,
  )
  await tellServer('anda')
  const again15 = await lookAgain(BRIDGE, {}, silent)
  check(
    '"Tentar novamente": it is waited for again',
    isWaiting(again15, silent) && !again15.advance.unknown,
  )
  await begin(`${BRIDGE}, after "Próxima fonte"`, 480, true, 'en')
  const nextOne = await through(BRIDGE, {
    failedFiles: [silent.waits.fileId],
  })
  check(
    '"Próxima fonte": English plays, since she asked',
    heightOf(nextOne, nextOne.fileId) === 480 &&
      (await follow(nextOne.url)).sent,
    say(nextOne),
  )
}
await tellServer('baixar')
beginCase('case 11: an older app, with no marksAudio')
older = true
const was = await pick(NIGHT, 720, 1080, {
  what: `${NIGHT}, 720p picked in an older app`,
})
check('Portuguese goes up first there too', plays(was, 1080), `${was.opened}p`)
const wasRow = await pick(NIGHT, 480, 480, {
  row: 'en',
  what: `${NIGHT}, the marked 480p picked in an older app`,
})
check('its marked row plays English', plays(wasRow, 480), `${wasRow.opened}p`)
const wasDown = await pick('tt9000106', 720, 480, {
  what: 'tt9000106, 720p picked in an older app',
})
check('it goes down', plays(wasDown, 480), `${wasDown.opened}p`)
const wasUp = await pick('tt9000104', 720, 1080, {
  what: 'tt9000104, 720p picked in an older app',
})
check('it goes up', plays(wasUp, 1080), `${wasUp.opened}p`)
const wasOver = await pick('tt9000104', 720, undefined, {
  ...over,
  what: 'tt9000104, 720p picked over the film in an older app',
})
check('over the film, it stays', wasOver.kept === true)
await begin(`${BRIDGE}, in an older app, while it downloads`, 1080, false)
const old = await through(BRIDGE)
check(
  'it is held for 10 s, and told to ask again, with no address',
  old.status === 202 &&
    old.advance?.reason === 'preparing' &&
    !old.url &&
    old.advance.remaining > 0 &&
    old.ms >= 9500,
  `${old.ms} ms`,
)
const oldAgain = await through(BRIDGE, {
  failedFiles: [old.advance?.fileId],
  from: old.advance?.next,
  links: old.advance?.links,
})
check(
  'and again, for the same file: English does not start',
  oldAgain.advance?.reason === 'preparing' && !oldAgain.url,
)
await tellServer('preparado')
await begin(`${BRIDGE}, in an older app, once it is there`, 1080, true)
const oldPlays = await through(BRIDGE, {
  failedFiles: [old.advance?.fileId, oldAgain.advance?.fileId],
  from: oldAgain.advance?.next,
})
check(
  'then the Portuguese one plays',
  heightOf(oldPlays, oldPlays.fileId) === 1080 &&
    (await follow(oldPlays.url)).sent,
)
older = false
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
for (const [path, { picture, voices }] of Object.entries(clips)) {
  const { bytes } = await ask('http://localhost:5181' + path)
  check(
    `${path} has the picture and the voices it says`,
    sizeOf(bytes) === picture && voicesOf(bytes) === voices,
    `${sizeOf(bytes)} ${voicesOf(bytes)}`,
  )
}
check(
  'no address given to the device has a port of the host',
  !seen.length,
  seen.join('; '),
)
process.exit(bad ? 1 : 0)
