// The manual fixture (`finder-fixture.ts`) with a debrid, for what only a real
// device shows of a copy that is slow, refused or being prepared (#4669): the
// real resolver looks for the files of a title, and an addon and a TorBox that
// answer from here have what `CASES` says. Nothing here asks the network.
//
//   node --import ./e2e/device-cases.ts .output/server/index.mjs
//
// The files are NZBs, which only a debrid opens: the app takes a torrent to its
// own engine, and that one would look for peers.
//
// Each request of a clip is told in the console and at `/casos/pedidos`: the
// pictures look alike, and an address may have another one than it names.
//
// At the fake Google's port: `/casos` lists the titles and the login, `/casos/cair` drops
// every connection to a clip and refuses new ones, `/casos/voltar` ends that,
// `/casos/preparado` ends the preparing, and `/casos/devagar` makes every
// title take its time to open, until `/casos/depressa`.
//
// A copy that has to be downloaded moves 1% a second and stops at 99% until
// `/casos/preparado`; `/casos/baixar` begins every download anew. Meanwhile
// `/casos/parado` holds them where they are, `/casos/mudo` has TorBox say nothing
// of them, and `/casos/anda` ends both.
//
// Bruno asks for Portuguese and then English, and every film is as long as its clip:
// a minute.
//
// `/casos/calar` has every 720p answer and send no byte of its film, for a file
// with no picture (#4808), until `/casos/voltar`. `/casos/cortar` drops the 1080p
// alone: a film that loses its link while another quality gets ready beside it.
//
// Started with `FINDER_FIXTURE_ADDONS=2`, there is a second addon, which has no file
// of any title, so what plays never depends on it. It answers at once, until
// `/casos/addon-lento` (after 4 s), `/casos/addon-falha` (503) or
// `/casos/addon-mudo` (never); `/casos/addon-rapido` ends them. The server keeps what
// an addon answered of a title for a while: each needs a title not asked for yet, or
// a new start.
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

const HOUSEHOLD = 'casa-do-bruno'
/** Past the half of the 15 s of a search that a slow file has, and within them
 * all. */
const SLOW_MS = 10_000

type File = {
  height: 1080 | 720 | 480
  /** What its listing names; both voices without it. English alone is a clip of
   * 480p. */
  voice?: 'pt' | 'en'
  /** How TorBox answers when its link is asked for. */
  link?: 'slow' | 'restricted' | 'missing'
  /** TorBox says that it has it, and then takes its time to bring it. One it
   * says it lacks would come after every other, and never be tried. */
  preparing?: true
  /** TorBox says that it lacks it, and downloads it once it is asked to. */
  download?: true
}
type Case = {
  title: string
  says: string
  files: File[]
  /** Its 1080p comes little by little. */
  paced?: true
}

const good: File[] = [{ height: 1080 }, { height: 720 }]
const CASES: Record<string, Case> = {
  tt9000101: {
    title: 'O Farol de Areia',
    says: '1080p plays; the only 720p takes 10 s to open',
    files: [{ height: 1080 }, { height: 720, link: 'slow' }],
  },
  tt9000102: {
    title: 'Maré Baixa',
    says: 'the best copy, 1080p, takes 10 s to open; 720p opens at once',
    files: [{ height: 1080, link: 'slow' }, { height: 720 }],
  },
  tt9000103: {
    title: 'Cidade de Vidro',
    says: '1080p plays; TorBox is still preparing the 720p',
    files: [{ height: 1080 }, { height: 720, preparing: true }],
  },
  tt9000104: {
    title: 'As Horas Lentas',
    says: '1080p plays; of the two 720p one is refused (451) and one is gone (404), and only the 1080p is left',
    files: [
      { height: 1080 },
      { height: 720, link: 'restricted' },
      { height: 720, link: 'missing' },
    ],
  },
  tt9000106: {
    title: 'Curta da Madrugada',
    says: '1080p plays; both 720p fail as above, and 480p plays: a 720p goes down to it',
    files: [
      { height: 1080 },
      { height: 720, link: 'restricted' },
      { height: 720, link: 'missing' },
      { height: 480 },
    ],
  },
  tt9000203: {
    title: 'Noite de Estreia',
    says: '1080p plays and the 720p is refused, both in Portuguese alone; 480p is only in English',
    files: [
      { height: 1080, voice: 'pt' },
      { height: 720, voice: 'pt', link: 'restricted' },
      { height: 480, voice: 'en' },
    ],
  },
  tt9000201: {
    title: 'Ponte Aérea',
    says: '1080p in Portuguese has to be downloaded, and 480p in English is ready: the first is waited for, and plays',
    files: [
      { height: 1080, voice: 'pt', download: true },
      { height: 480, voice: 'en' },
    ],
  },
  tt9000202: {
    title: 'O Último Bonde',
    says: '720p plays in Portuguese; its 1080p has to be downloaded, for a quality picked over the film',
    files: [
      { height: 1080, voice: 'pt', download: true },
      { height: 720, voice: 'pt' },
      { height: 480, voice: 'en' },
    ],
  },
  tt9000303: {
    title: 'Rio Abaixo',
    says: '1080p plays; of the two 720p the one listed first has to be downloaded and the other is ready, and goes first; 480p plays, for a 720p with no picture',
    files: [
      { height: 1080 },
      { height: 720, download: true },
      { height: 720 },
      { height: 480 },
    ],
  },
  tt9000105: {
    title: 'Sal e Ferrugem',
    says: '1080p comes little by little, for a connection lost while it plays; 720p plays, and 480p has to be downloaded',
    files: [...good, { height: 480, download: true }],
    paced: true,
  },
}

/** The addresses `direct-link.ts` takes of a fixture's file. It takes four, and
 * only the 720p is at one with its own name. Each has the same clip for every
 * title, so an address that the app kept is never another clip. */
const CLIPS = {
  1080: '/fixture-96.webm',
  720: '/fixture-wide-720.webm',
  480: '/fixture-wide-2160.webm',
  english: '/fixture.webm',
}
/** What of a paced clip comes at once, some 20 s, and then in each second: a
 * little more than it plays. The clip in 1080p is over 2 MB for it: the app asks
 * for the first 2 MB of a file in one piece, and does not open one that ends
 * within them before all of it came (`OpeningBytes.kt`). */
const [PACED_AT_ONCE, PACED_BYTES] = [1_080_000, 67_000]

const fileOf = (name: string) =>
  readFileSync(new URL(`./fixture-${name}.webm`, import.meta.url))
/** The clip at each address: what it is listed as, its picture, its voices and
 * its file. The voices are two quiet tones, Portuguese at 220 Hz and English at
 * 440 Hz. */
const SERVED: Record<
  string,
  { quality: string; picture: string; voices: string; bytes: Buffer }
> = {
  [CLIPS[1080]]: {
    quality: '1080p',
    picture: '1920x800',
    voices: 'pt+en',
    bytes: fileOf('voices-1080'),
  },
  [CLIPS[720]]: {
    quality: '720p',
    picture: '1280x534',
    voices: 'pt+en',
    bytes: fileOf('voices-720'),
  },
  [CLIPS[480]]: {
    quality: '480p',
    picture: '854x356',
    voices: 'pt+en',
    bytes: fileOf('voices-480'),
  },
  [CLIPS.english]: {
    quality: '480p',
    picture: '854x356',
    voices: 'en',
    bytes: fileOf('english-480'),
  },
}
const clipOf = ({ height, voice }: File) =>
  CLIPS[voice === 'en' ? 'english' : height]
/** The title each address was last given for, by its id. Several have the same
 * clip, so it is the one that asks only while one device plays one title. */
const givenFor = new Map<string, string>()
const titleOf = (film: string) => CASES[film]?.title ?? film

const MOST_KEPT = 200
const requests: object[] = []

function answerOf(pathname: string) {
  if (offline || (cut && pathname === CLIPS[1080])) return 'refused'
  return silent && pathname === CLIPS[720] ? 'silent' : 'sent'
}

/** Keeps what was asked, and nothing else of the request. */
function record(pathname: string, answer: string, range = '') {
  const [bytes = 'whole'] = /^bytes=\d*-\d*$/.exec(range) ?? []
  const { quality, picture, voices } = SERVED[pathname]!
  const one = {
    time: new Date().toISOString(),
    title: titleOf(givenFor.get(pathname) ?? 'none yet'),
    quality,
    picture,
    voices,
    bytes: bytes.replace('bytes=', ''),
    answer,
  }
  requests.push(one)
  if (requests.length > MOST_KEPT) requests.shift()
  console.log('fixture: clip', ...Object.values(one))
}

let prepared = false
let offline = false
/** Only the 1080p is. */
let cut = false
/** The 720p sends nothing of its film. */
let silent = false
/** Every link takes as long as a slow one: there is time to pick a quality while
 * a title opens. */
let slowly = false
/** How the second addon answers, when there is one. */
let second: 'quick' | 'slow' | 'fails' | 'silent' = 'quick'
/** Past the 3 s that a search gives the addons, and within the 8 s of each. */
const SECOND_MS = 4000
const indexer = 'https://indexer.test/'
const hashOf = (link: string) => createHash('md5').update(link).digest('hex')
/** Every file asked for so far, by the hash TorBox knows it by; its place is
 * its number there. */
const known = new Map<string, { film: string; file: File }>()

/** The voices as the name of a release tells them. */
const LISTED = {
  pt: 'Dublado',
  en: 'English',
  both: 'Portugues.English',
}
const filesOf = (film: string) => CASES[film]?.files ?? good

function streams(film: string) {
  return filesOf(film).map((file, i) => {
    const nzbUrl = `${indexer}${film}/${i}`
    known.set(hashOf(nzbUrl), { film, file })
    const release = `${film}.${file.height}p.WEB-DL.${LISTED[file.voice ?? 'both']}.${i}`
    return {
      name: `Fixture ${file.height}p`,
      title: release,
      nzbUrl,
      behaviorHints: { filename: `${release}.webm` },
    }
  })
}

const answer = (data: unknown) =>
  Response.json({ success: true, error: null, data })
const refusal = (status: number, error: string) =>
  Response.json({ success: false, error, data: null }, { status })

const isReady = ({ preparing, download }: File) =>
  !(preparing || download) || prepared
/** When each download was asked for, by its hash, and how the ones under way
 * go. */
const downloads = new Map<string, number>()
let going: 'moves' | 'stands' | 'silent' = 'moves'
/** Where a download stood when it was held. */
let stoodAt = 0

/** How far it is, from 0 to 0.99: only `/casos/preparado` ends it. */
function progressOf(hash: string) {
  const until = going === 'stands' ? stoodAt : Date.now()
  const seconds = (until - (downloads.get(hash) ?? until)) / 1000
  return Math.max(0, Math.min(99, Math.floor(seconds))) / 100
}
const numbered = (id: string | null) => [...known][Number(id)]
const rowOf = (hash: string) => ({
  id: [...known.keys()].indexOf(hash),
  hash,
})

/** How TorBox answers for a file whose link it does not give. */
const REFUSALS = {
  restricted: () => refusal(451, 'ITEM_NOT_ALLOWED'),
  missing: () => refusal(404, 'LINK_OFFLINE'),
}

async function linkOf(id: string | null, signal?: AbortSignal | null) {
  const { film, file } = numbered(id)![1]
  const { height, link = 'given' } = file
  console.log(`fixture: ${film} ${height}p, link ${link}`)
  if (link === 'restricted' || link === 'missing') return REFUSALS[link]()
  if (link === 'slow' || slowly)
    await sleep(SLOW_MS, undefined, { signal: signal ?? undefined })
  const clip = clipOf(file)
  givenFor.set(clip, film)
  return answer(process.env.GOOGLE_STUB_ORIGIN + clip)
}

function itemOf(id: string | null) {
  const [hash, { film, file }] = numbered(id)!
  const ready = isReady(file)
  if (!ready && going === 'silent') return refusal(503, 'DATABASE_ERROR')
  return answer({
    ...rowOf(hash),
    download_state: ready ? 'cached' : 'downloading',
    ...(file.download &&
      !ready && {
        progress: progressOf(hash),
        download_speed: going === 'stands' ? 0 : 2_000_000,
      }),
    download_present: ready,
    download_finished: ready,
    files: ready ? [{ id: 0, name: `${film}.${file.height}p.webm` }] : null,
  })
}

/** TorBox, by the path of each call, with the files of every title asked for in
 * its account. */
const TORBOX: Record<
  string,
  (asked: URLSearchParams, init?: RequestInit) => Response | Promise<Response>
> = {
  'usenet/checkcached': (asked) => {
    const hashes = asked.get('hash')!.split(',')
    const has = (hash: string) => {
      const file = known.get(hash)?.file
      return file && (!file.download || isReady(file))
    }
    return answer(hashes.filter(has).map((hash) => ({ hash })))
  },
  'usenet/createusenetdownload': (_, init) => {
    const form = init!.body as FormData
    const hash = hashOf(form.get('link') as string)
    const { film, file } = known.get(hash)!
    if (file.download && !downloads.has(hash)) {
      downloads.set(hash, Date.now())
      console.log(`fixture: ${film} ${file.height}p, download started`)
    }
    return answer({ usenetdownload_id: rowOf(hash).id })
  },
  // Only what it was asked to download is in the account.
  'usenet/mylist': () => answer([...downloads.keys()].map(rowOf)),
  'usenet/myitem': (asked) => itemOf(asked.get('id')),
  'usenet/requestdl': (asked, init) =>
    linkOf(asked.get('usenet_id'), init?.signal),
}
/** It has no torrent, and has nothing to remove. */
const nothing = () => answer([])

const nobody = () => new Response(null, { status: 503 })

async function secondAddon(signal?: AbortSignal | null) {
  if (second === 'fails') return nobody()
  if (second === 'slow' || second === 'silent')
    // Never, but for the end of the request.
    await sleep(second === 'slow' ? SECOND_MS : 2 ** 31 - 1, undefined, {
      signal: signal ?? undefined,
    })
  return Response.json({ streams: [] })
}

/** Who answers in the place of each outside address. */
const HOSTS: Record<
  string,
  (url: URL, init?: RequestInit) => Response | Promise<Response>
> = {
  'addon.test': ({ pathname }) => {
    const [film = ''] = /tt\d+/.exec(pathname) ?? []
    return Response.json({ streams: streams(film) })
  },
  'second-addon.test': (_, init) => secondAddon(init?.signal),
  'api.torbox.app': ({ pathname, searchParams }, init) =>
    (TORBOX[pathname.replace('/v1/api/', '')] ?? nothing)(searchParams, init),
}

const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  return url.hostname === 'localhost'
    ? real(input, init)
    : (HOSTS[url.hostname] ?? nobody)(url, init)
}

// Its fixed sources would leave the resolver out.
delete process.env.FILMES_PLAYBACK_SOURCES
process.env.FILMES_TORRENTIO_URL = 'https://addon.test/'
if (process.env.FINDER_FIXTURE_ADDONS === '2')
  process.env.FILMES_BRAZUCA_URL = 'https://second-addon.test/'

/** What "Entrar com senha" asks for in the app: no browser is needed then. Made
 * up at each start, unless it is chosen: digits only, for a TV's remote. */
const LOGIN = {
  identifier: 'casa-fixture',
  password:
    process.env.FINDER_FIXTURE_PASSWORD ||
    String(randomInt(100_000, 1_000_000)),
}

/** The minutes of every film: every clip here lasts one, and the app leaves a file
 * that is not as long as its film (`notAsLongAs`, #3607). The title's page, the
 * shelves and a play's details all read them here. */
const CLIP_MINUTES = 1

function shortenFilms(database: string) {
  using db = new DatabaseSync(database)
  db.prepare("UPDATE filmes SET duracao_min = ? WHERE kind = 'film'").run(
    CLIP_MINUTES,
  )
}

/** Portuguese and then English, since the titles here are told by which of the
 * two plays; without it, the title's own language comes first, and it is English. */
const AUDIO = {
  audioLanguages: ['pt-BR', 'en'],
  onlyAudioLanguages: false,
  maxResolution: 0,
}

/** Bruno's Conta and his audio languages, and in his Casa the login and the debrid
 * key, which only the TorBox above gets. */
async function prepareCasa() {
  const {
    audioProfileSet,
    DEFAULT_AUDIO_PROFILE,
    makeEngine,
    setHouseholdDebrid,
    setHouseholdLogin,
  } = await import('../../packages/engine/src/index.ts')
  const { signedUp } = await import('../../packages/engine/test/consent.ts')
  const { DATA_REPO_PATH, FILMES_DATABASE } = process.env
  shortenFilms(FILMES_DATABASE!)
  const engine = makeEngine(
    {
      ...process.env,
      FILMES_DADOS: DATA_REPO_PATH,
      FILMES_BANCO: FILMES_DATABASE,
    },
    { nightly: false },
  )
  // The fake Google's id of an account is its e-mail.
  const email = 'bruno@example.org'
  const { identifier, password } = LOGIN
  const debrid = { service: 'torbox', key: randomUUID() } as const
  const as = { owner: 'bruno' }
  const profile = { ...DEFAULT_AUDIO_PROFILE, ...AUDIO }
  try {
    for (const { exitCode, output } of [
      await engine.run(signedUp({ sub: email, email, name: null })),
      await engine.run(setHouseholdLogin(HOUSEHOLD, identifier, password), as),
      await engine.run(
        setHouseholdDebrid({ household: HOUSEHOLD, ...debrid }),
        as,
      ),
      await engine.run(audioProfileSet({ person: 'bruno', profile }), as),
    ])
      if (exitCode !== 0)
        throw new Error(`the Casa is not ready: ${JSON.stringify(output)}`)
  } finally {
    await engine.dispose()
  }
}

const playing = new Map<ServerResponse, string>()

/** The first and last byte `range` asks for, of `length`. */
function asked(length: number, range = '') {
  const [, from = '0', to] = /^bytes=(\d+)-(\d*)/.exec(range) ?? []
  const last = length - 1
  return { start: Number(from), end: Math.min(Number(to || last), last) }
}

/** What the answer says of the part from `start` to `end`. */
const partOf = (start: number, end: number, length: number) => ({
  'content-range': `bytes ${start}-${end}/${length}`,
  'access-control-expose-headers': 'content-range',
})

/** Writes `bytes`, the first `atOnce` of them and then some each second. */
async function pace(response: ServerResponse, bytes: Buffer, atOnce: number) {
  response.write(bytes.subarray(0, atOnce))
  for (
    let at = atOnce;
    at < bytes.length && !response.destroyed;
    at += PACED_BYTES
  ) {
    await sleep(1000)
    response.write(bytes.subarray(at, at + PACED_BYTES))
  }
  response.end()
}

/** What the answer says before the bytes of `clip`, and which ones they are. */
function sendHead(
  clip: Buffer,
  range: string | undefined,
  response: ServerResponse,
) {
  const { start, end } = asked(clip.length, range)
  response.writeHead(range ? 206 : 200, {
    'content-type': 'video/webm',
    'accept-ranges': 'bytes',
    'content-length': end + 1 - start,
    'access-control-allow-origin': '*',
    ...(range && partOf(start, end, clip.length)),
  })
  response.flushHeaders()
  return { start, end }
}

/** The part of `clip` that `range` asks for, all at once or `paced`. */
function sendPart(
  clip: Buffer,
  range: string | undefined,
  response: ServerResponse,
  paced: boolean,
) {
  const { start, end } = sendHead(clip, range, response)
  const bytes = clip.subarray(start, end + 1)
  // What is read of its end is not the film.
  if (!paced || start >= clip.length - PACED_AT_ONCE) response.end(bytes)
  else void pace(response, bytes, Math.max(PACED_AT_ONCE - start, 0))
}

const ACTIONS: Record<string, () => void> = {
  '/casos': () => {},
  '/casos/cair': () => {
    offline = true
    for (const response of playing.keys()) response.destroy()
  },
  '/casos/cortar': () => {
    cut = true
    for (const [response, pathname] of playing)
      if (pathname === CLIPS[1080]) response.destroy()
  },
  '/casos/calar': () => {
    silent = true
  },
  '/casos/voltar': () => {
    offline = false
    cut = false
    silent = false
  },
  '/casos/preparado': () => {
    prepared = true
  },
  '/casos/baixar': () => {
    prepared = false
    downloads.clear()
    going = 'moves'
  },
  '/casos/parado': () => {
    going = 'stands'
    stoodAt = Date.now()
  },
  '/casos/mudo': () => {
    going = 'silent'
  },
  '/casos/anda': () => {
    going = 'moves'
  },
  '/casos/devagar': () => {
    slowly = true
  },
  '/casos/depressa': () => {
    slowly = false
  },
  '/casos/addon-lento': () => {
    second = 'slow'
  },
  '/casos/addon-falha': () => {
    second = 'fails'
  },
  '/casos/addon-mudo': () => {
    second = 'silent'
  },
  '/casos/addon-rapido': () => {
    second = 'quick'
  },
}

function tell(response: ServerResponse, what: object) {
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(what, null, 2))
}

/** Does what the address says, and tells how things are. */
function told(act: () => void, response: ServerResponse) {
  act()
  const cases = Object.entries(CASES).map(([film, { title, says }]) => ({
    film,
    title,
    says,
  }))
  tell(response, {
    offline,
    cut,
    silent,
    prepared,
    slowly,
    going,
    second,
    login: LOGIN,
    cases,
  })
}

/** A clip, which `cair` may cut. */
function sendClip(
  pathname: string,
  { headers: { range } }: IncomingMessage,
  response: ServerResponse,
) {
  const answer = answerOf(pathname)
  record(pathname, answer, range)
  if (answer === 'refused') return response.destroy()
  playing.set(response, pathname)
  response.once('close', () => playing.delete(response))
  const { bytes } = SERVED[pathname]!
  if (answer === 'silent') {
    sendHead(bytes, range, response)
    return
  }
  // Only how fast it comes depends on the title.
  const paced = CASES[givenFor.get(pathname) ?? '']?.paced === true
  sendPart(bytes, range, response, paced && pathname === CLIPS[1080])
}

/** Which clip each address has, without its bytes. */
const pictures = () =>
  Object.fromEntries(
    Object.entries(SERVED).map(([path, { quality, picture, voices }]) => [
      path,
      { quality, picture, voices },
    ]),
  )

/** The subtitle that the fake Google has for one title is this one's too. */
function askSubtitle(request: IncomingMessage) {
  if (request.url!.startsWith('/opensubtitles-v3/'))
    request.url = request.url!.replace('tt9000106', 'tt9000105')
}

function serve(
  request: IncomingMessage,
  response: ServerResponse,
  others: () => void,
) {
  const { pathname } = new URL(request.url!, 'http://localhost')
  const act = ACTIONS[pathname]
  if (act) told(act, response)
  else if (pathname === '/casos/pedidos')
    tell(response, { clips: pictures(), requests })
  else if (SERVED[pathname]) sendClip(pathname, request, response)
  else {
    askSubtitle(request)
    others()
  }
}

if (isMainThread) {
  await prepareCasa()
  console.log(
    `fixture: enter the app as ${LOGIN.identifier}, password ${LOGIN.password}`,
  )
  const { google } = await import('./fake-google.ts')
  const listeners = google.listeners('request') as ((
    ...to: [IncomingMessage, ServerResponse]
  ) => void)[]
  google.removeAllListeners('request')
  google.on('request', (request, response) =>
    serve(request, response, () => {
      for (const listen of listeners) listen(request, response)
    }),
  )
}
