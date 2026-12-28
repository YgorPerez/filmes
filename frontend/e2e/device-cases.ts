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
// At the fake Google's port: `/casos` lists the titles and the login, `/casos/cair` drops
// every connection to a clip and refuses new ones, `/casos/voltar` ends that,
// and `/casos/preparado` ends the preparing.
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

const HOUSEHOLD = 'casa-do-bruno'
/** Past the half of the 15 s of a search that a slow file has, and within them
 * all. */
const SLOW_MS = 10_000

type File = {
  height: 1080 | 720
  /** How TorBox answers when its link is asked for. */
  link?: 'slow' | 'restricted' | 'missing'
  /** TorBox says that it has it, and then takes its time to bring it. One it
   * says it lacks would come after every other, and never be tried. */
  preparing?: true
  /** Its clip comes little by little. */
  paced?: true
}
type Case = { title: string; says: string; files: File[] }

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
    says: '1080p plays; of the two 720p one is refused (451) and one is gone (404)',
    files: [
      { height: 1080 },
      { height: 720, link: 'restricted' },
      { height: 720, link: 'missing' },
    ],
  },
  tt9000105: {
    title: 'Sal e Ferrugem',
    says: '1080p comes little by little, for a connection lost while it plays',
    files: [{ height: 1080, paced: true }, { height: 720 }],
  },
}

/** The addresses `direct-link.ts` takes of a fixture's file, with the picture
 * each has here: the tall ones only, as no address has the 1080p. */
const CLIPS = {
  1080: '/fixture-96.webm',
  720: '/fixture-wide-720.webm',
  paced: '/fixture.webm',
}
const TALL = readFileSync(new URL('./fixture-wide-1080.webm', import.meta.url))
/** What of the paced clip comes at once, some 20 s, and then in each second:
 * a little more than it plays. */
const [PACED_AT_ONCE, PACED_BYTES] = [7000, 500]

let prepared = false
const indexer = 'https://indexer.test/'
const hashOf = (link: string) => createHash('md5').update(link).digest('hex')
/** Every file asked for so far, by the hash TorBox knows it by; its place is
 * its number there. */
const known = new Map<string, { film: string; file: File }>()

const filesOf = (film: string) => CASES[film]?.files ?? good

function streams(film: string) {
  return filesOf(film).map((file, i) => {
    const nzbUrl = `${indexer}${film}/${i}`
    known.set(hashOf(nzbUrl), { film, file })
    const release = `${film}.${file.height}p.WEB-DL.Dublado.${i}`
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

const isReady = ({ preparing }: File) => !preparing || prepared
const numbered = (id: string | null) => [...known][Number(id)]
const rowOf = (hash: string) => ({
  id: [...known.keys()].indexOf(hash),
  hash,
})

async function linkOf(id: string | null, signal?: AbortSignal | null) {
  const { film, file } = numbered(id)![1]
  console.log(`fixture: ${film} ${file.height}p, link ${file.link ?? 'given'}`)
  if (file.link === 'restricted') return refusal(451, 'ITEM_NOT_ALLOWED')
  if (file.link === 'missing') return refusal(404, 'LINK_OFFLINE')
  if (file.link === 'slow')
    await sleep(SLOW_MS, undefined, { signal: signal ?? undefined })
  const clip = CLIPS[file.paced ? 'paced' : file.height]
  return answer(process.env.GOOGLE_STUB_ORIGIN + clip)
}

function itemOf(id: string | null) {
  const [hash, { film, file }] = numbered(id)!
  const ready = isReady(file)
  return answer({
    ...rowOf(hash),
    download_state: ready ? 'cached' : 'downloading',
    download_present: ready,
    download_finished: ready,
    files: ready ? [{ id: 0, name: `${film}.${file.height}p.webm` }] : null,
  })
}

/** TorBox, with the files of every title asked for in its account. */
async function torbox(url: URL, init?: RequestInit) {
  const asked = url.searchParams
  switch (url.pathname.replace('/v1/api/', '')) {
    case 'usenet/checkcached': {
      const hashes = asked.get('hash')!.split(',')
      return answer(
        hashes.filter((hash) => known.has(hash)).map((hash) => ({ hash })),
      )
    }
    case 'usenet/createusenetdownload': {
      const form = init!.body as FormData
      const { id } = rowOf(hashOf(form.get('link') as string))
      return answer({ usenetdownload_id: id })
    }
    case 'usenet/mylist':
      return answer([])
    case 'usenet/myitem':
      return itemOf(asked.get('id'))
    case 'usenet/requestdl':
      return linkOf(asked.get('usenet_id'), init?.signal)
    default:
      // No torrent, and nothing to remove.
      return answer([])
  }
}

const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === 'localhost') return real(input, init)
  const film = /\/stream\/\w+\/(tt\d+)/.exec(url.pathname)?.[1]
  if (url.hostname === 'addon.test' && film)
    return Response.json({ streams: streams(film) })
  if (url.hostname === 'api.torbox.app') return torbox(url, init)
  return new Response(null, { status: 503 })
}

// Its fixed sources would leave the resolver out.
delete process.env.FILMES_PLAYBACK_SOURCES
process.env.FILMES_TORRENTIO_URL = 'https://addon.test/'

/** What "Entrar com senha" asks for in the app: no browser is needed then. Made
 * up at each start, unless it is chosen: digits only, for a TV's remote. */
const LOGIN = {
  identifier: 'casa-fixture',
  password:
    process.env.FINDER_FIXTURE_PASSWORD ||
    String(randomInt(100_000, 1_000_000)),
}

/** Bruno's Conta, and in his Casa the login and the debrid key, which only the
 * TorBox above gets. */
async function prepareCasa() {
  const { makeEngine, setHouseholdDebrid, setHouseholdLogin } =
    await import('../../packages/engine/src/index.ts')
  const { signedUp } = await import('../../packages/engine/test/consent.ts')
  const { DATA_REPO_PATH, FILMES_DATABASE } = process.env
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
  try {
    for (const { exitCode, output } of [
      await engine.run(signedUp({ sub: email, email, name: null })),
      await engine.run(setHouseholdLogin(HOUSEHOLD, identifier, password), as),
      await engine.run(
        setHouseholdDebrid({ household: HOUSEHOLD, ...debrid }),
        as,
      ),
    ])
      if (exitCode !== 0)
        throw new Error(`the Casa is not ready: ${JSON.stringify(output)}`)
  } finally {
    await engine.dispose()
  }
}

let offline = false
const playing = new Set<ServerResponse>()

/** The 1080p clip, all at once or `paced`. */
async function sendTall(
  { headers }: IncomingMessage,
  response: ServerResponse,
  paced: boolean,
) {
  const [, from, to] = /^bytes=(\d+)-(\d*)/.exec(headers.range ?? '') ?? []
  const start = Number(from ?? 0)
  const end = Math.min(to ? Number(to) : TALL.length - 1, TALL.length - 1)
  response.writeHead(from ? 206 : 200, {
    'content-type': 'video/webm',
    'accept-ranges': 'bytes',
    'content-length': end + 1 - start,
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'content-range',
    ...(from && { 'content-range': `bytes ${start}-${end}/${TALL.length}` }),
  })
  const bytes = TALL.subarray(start, end + 1)
  // What is read of its end is not the film.
  if (!paced || start >= TALL.length - PACED_AT_ONCE) return response.end(bytes)
  const first = Math.max(PACED_AT_ONCE - start, 0)
  response.write(bytes.subarray(0, first))
  for (let at = first; at < bytes.length && !response.destroyed;) {
    await sleep(1000)
    response.write(bytes.subarray(at, (at += PACED_BYTES)))
  }
  response.end()
}

const ACTIONS: Record<string, () => void> = {
  '/casos': () => {},
  '/casos/cair': () => {
    offline = true
    for (const response of playing) response.destroy()
  },
  '/casos/voltar': () => {
    offline = false
  },
  '/casos/preparado': () => {
    prepared = true
  },
}

function serve(
  request: IncomingMessage,
  response: ServerResponse,
  others: () => void,
) {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  const act = ACTIONS[pathname]
  if (act) {
    act()
    response.setHeader('content-type', 'application/json; charset=utf-8')
    const cases = Object.entries(CASES).map(([film, { title, says }]) => ({
      film,
      title,
      says,
    }))
    return response.end(
      JSON.stringify({ offline, prepared, login: LOGIN, cases }, null, 2),
    )
  }
  if (!pathname.endsWith('.webm')) return others()
  if (offline) return response.destroy()
  playing.add(response)
  response.once('close', () => playing.delete(response))
  if (pathname === CLIPS[720]) return others()
  void sendTall(request, response, pathname === CLIPS.paced)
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
