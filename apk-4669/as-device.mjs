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
const { pickTold, takesOver } = await import(
  new URL('packages/finder/player-pick.ts', root)
)
const mayTakeOver = process.env.RULE_OFF ? () => true : takesOver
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
  // The language this Casa asks for.
  audio: 'pt-BR',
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

/** An app from before the field `marksAudio`: it says that a quality was picked,
 * and not whether the row was marked. */
let older = false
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
  if (asked && playing && !mayTakeOver(asked, opened, playing)) {
    const { notice } = told('failed')
    console.log(
      `  the player's rule keeps the film: the ${opened}p does not take its place. "${notice}"`,
    )
    return { opened, kept: true, notice }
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
    if (last.url)
      return {
        ...state(await offered(last, asked, playing, failedFiles, wanted)),
        ms,
      }
    const reason = last.advance?.reason ?? last.error
    check(
      'an answer with no address says why',
      Boolean(reason) && !last.torrent,
      `${last.status} ${reason}`,
    )
    reasons.push(reason)
    if (!last.advance?.fileId) return state()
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
  if (!done.got) await further(film, asked, playing, done, more, wanted)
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
console.log('case 1: an exact quality whose only copy is slow')
const slow = await pick('tt9000101', 720, 720, over)
check(
  'it is waited for',
  plays(slow, 720) && slow.ms >= 9500 && slow.ms < 15000,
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
const waited = await pick('tt9000102', 1080, 1080, { playing: 720 })
check(
  'picked, the slow one is waited for',
  plays(waited, 1080) && waited.ms >= 9500,
  `${waited.ms} ms`,
)
console.log('case 3: a file being prepared')
const film3 = await start('tt9000103', 1080)
const prep = await pick('tt9000103', 720, undefined, over)
check(
  'it says preparing, and the film stays',
  prep.reasons.join() === 'preparing' && prep.kept,
  `${prep.reasons}`,
)
const castPrep = await castPick('tt9000103', 720, film3.sourceDetails)
check('and so on Cast', castPrep === '409 preparing', castPrep)
await filmGoesOn('tt9000103', 1080, film3.url)
await ask('http://localhost:5181/casos/preparado')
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
console.log('case 4: refused copies, and only the 1080p is left')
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
console.log('case 6: another quality at once, for the second player')
await start('tt9000201', 1080)
const next = await pick('tt9000201', 720, 720, over)
check('720p with no wait', plays(next, 720) && next.ms < 3000, `${next.ms} ms`)
console.log('case 7: refused copies, and a lower one is left')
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
console.log('case 8: the quality picked breaks later')
const brokenAt = (done) => ({
  failed: [...done.failedFiles, done.last.fileId],
  blocked: done.blocked,
  from: done.last.next,
})
const opening = await pick('tt9000201', 720, 720, {
  what: 'tt9000201, 720p picked while the title opens',
})
await begin(
  'tt9000201, that 720p breaks, and only the 1080p is left',
  1080,
  true,
)
check(
  'the 1080p plays',
  plays(
    await askOn('tt9000201', PICKED(720), { asked: 720, ...brokenAt(opening) }),
    1080,
  ),
)
const tall = await pick('tt9000201', 1080, 1080)
await begin('tt9000201, that 1080p breaks, and the 720p is left', 720, true)
check(
  'the 720p plays',
  plays(
    await askOn('tt9000201', PICKED(1080), { asked: 1080, ...brokenAt(tall) }),
    720,
  ),
)
console.log('case 9: two languages in the list')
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
console.log('case 10: a voice picked by hand, and then 720p')
for (const [who, en] of [
  ['the web', { voice: 'en' }],
  ['the app', { voice: 'en', asks: 'en' }],
]) {
  const by = `with the English voice, as ${who} asks`
  const same = await pick('tt9000201', 720, 720, {
    ...en,
    what: `tt9000201, 720p picked ${by}`,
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
console.log('case 11: an older app, with no marksAudio')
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
