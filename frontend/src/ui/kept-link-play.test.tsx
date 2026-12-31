// @vitest-environment happy-dom
// A title that played from a Real-Debrid link starts from it again (#2889).
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { SLOW_FILE, SLOW_STEP } from '../../test/slow-last-file'
import { film } from './film-props.fixture'

const FILE = 'a'.repeat(64)
const answer = (url: string) => ({
  url,
  fileId: FILE,
  next: 1,
  sources: [1, 2],
  sourceDetails: [
    { next: 1, fileId: FILE, audio: ['pt-BR'] },
    { next: 2, fileId: 'b'.repeat(64), audio: ['pt-BR'] },
  ],
  audio: ['pt-BR'],
})

type Body = Record<string, unknown>
let resolver: (body: Body) => Promise<Response> | Response
let saved: { position: number; revisions: number[] }
let asked: Body[]

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.finderExtension
  asked = []
  saved = { position: 0, revisions: [1] }
  resolver = () => Response.json(answer('https://link.example/first'))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Body
    if (url.endsWith('posicao')) {
      if (typeof body.position === 'number')
        saved = {
          position: body.position,
          revisions: [saved.revisions[0]! + 1],
        }
      return Response.json(saved)
    }
    if (!url.endsWith('resolver')) return Response.json({})
    asked.push(body)
    return resolver(body)
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function open(props = film) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  let leave: (() => void) | undefined
  return {
    player: () => result.current,
    video,
    play: () => act(() => result.current.play(0)),
    /** The element shows the source's first frame. */
    show: () =>
      act(async () => {
        leave = result.current.attach(video)
        Object.assign(video, { readyState: 4 })
        result.current.loaded(video)
        result.current.recovered()
      }),
    /** Somebody read the tracks of the file that plays. */
    read: (languages: string[]) =>
      act(async () => {
        const { fileStart, source } = result.current
        fileStart(source!.fileId).read({
          tracks: languages.map((language) => ({ language })),
          duration: 6000,
        })
      }),
    leave: () =>
      act(async () => {
        leave?.()
        unmount()
      }),
  }
}

/** Plays the title, stops at `seconds` and leaves. */
async function watchedUntil(seconds: number, props = film, tracks?: string[]) {
  const first = open(props)
  await first.play()
  await first.show()
  if (tracks) await first.read(tracks)
  first.video.currentTime = seconds
  await first.leave()
  asked = []
}
const never = () => new Promise<Response>(() => {})

it.each([false, true])(
  'restarts at zero and only saves after a picture (kept link: %s)',
  async (kept) => {
    await watchedUntil(620)
    if (!kept) localStorage.clear()
    const again = open()
    await act(() => again.player().restart())
    expect(again.player().source?.url).toBe('https://link.example/first')
    const { video } = again
    await act(async () => {
      again.player().attach(video)
      Object.assign(video, { readyState: 4 })
      again.player().loaded(video)
      again.player().save(video)
    })
    expect(video.currentTime).toBe(0)
    expect(saved.position).toBe(620000)
    await act(async () => again.player().recovered())
    video.currentTime = 12
    await act(async () => again.player().leave())
    expect(saved.position).toBe(12000)
  },
)

it('closing a restart without a picture leaves Continue at the old place', async () => {
  await watchedUntil(620)
  const again = open()
  await act(() => again.player().restart())
  await act(async () => {
    again.player().attach(again.video)
    Object.assign(again.video, { readyState: 4 })
    again.player().loaded(again.video)
    again.player().leave()
  })
  expect(again.player().left?.position).toBe(620000)
  expect(saved.position).toBe(620000)
  await again.play()
  await again.show()
  expect(again.video.currentTime).toBe(620)
})

it('starts from the link at the place she left, before the server answers', async () => {
  await watchedUntil(620)
  let respond!: (response: Response) => void
  resolver = () => new Promise((resolve) => (respond = resolve))
  const again = open()
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/first')
  expect(again.player().pending).toBe(false)
  await again.show()
  expect(again.video.currentTime).toBe(620)
  expect(asked).toHaveLength(1)
  again.video.currentTime = 624
  await act(async () =>
    respond(Response.json(answer('https://link.example/second'))),
  )
  // The film goes on from the same link, with the list to choose from.
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/first',
    sources: [1, 2],
  })
  expect(again.video.currentTime).toBe(624)
})

it('from a dead link to the search, the player never leaves the page', async () => {
  await watchedUntil(620)
  resolver = never
  const shown: boolean[] = []
  const { result } = renderHook(() => {
    const player = usePlayer(film, () => {})
    shown.push(Boolean(player.source || player.pending))
    return player
  })
  await act(() => result.current.play(0))
  shown.length = 0
  act(() => void result.current.play(1, true))
  expect(result.current.source).toBeUndefined()
  expect(shown).not.toContain(false)
})

it('goes to the place another device left', async () => {
  await watchedUntil(620)
  saved = { position: 900_000, revisions: [9] }
  resolver = never
  const again = open()
  await again.play()
  await again.show()
  expect(again.video.currentTime).toBe(900)
})

it.each(['error', 'no frame in 10 s'])(
  'a dead link (%s) is searched for again, its file included',
  async (kind) => {
    await watchedUntil(620)
    resolver = never
    if (kind !== 'error') vi.useFakeTimers()
    const again = open()
    await again.play()
    resolver = () => Response.json(answer('https://link.example/second'))
    if (kind === 'error') await act(() => again.player().play(1, true))
    else await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(again.player().source?.url).toBe('https://link.example/second')
    expect(asked.at(-1)).toMatchObject({ failedFiles: [], preferredFile: FILE })
    expect(again.player().failure).toBeUndefined()
    await again.show()
    expect(again.video.currentTime).toBe(620)
  },
)

it('a refusal stops the film, and the link is forgotten', async () => {
  await watchedUntil(620)
  resolver = () => Response.json({ error: 'playback_off' }, { status: 403 })
  const again = open()
  await again.play()
  expect(again.player().source).toBeUndefined()
  expect(again.player().failure?.message).toContain('não está liberada')
  expect(localStorage.getItem('finder:links')).toBeNull()
})

it('a file Real-Debrid blocked gives way to another', async () => {
  await watchedUntil(620)
  const other = {
    ...answer('https://link.example/other'),
    fileId: 'c'.repeat(64),
  }
  resolver = ({ blocked }) =>
    (blocked as string[]).includes(FILE)
      ? Response.json(other)
      : Response.json({
          advance: {
            fileId: FILE,
            next: 1,
            remaining: 1,
            reason: 'file_restricted',
          },
        })
  const again = open()
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/other')
})

it('while the last file plays, one the server was only slow with gives way and is not taken as refused', async () => {
  await watchedUntil(620)
  const list = answer('https://link.example/second')
  list.sourceDetails[1]!.fileId = SLOW_FILE
  resolver = ({ failedFiles }) =>
    (failedFiles as string[]).includes(SLOW_FILE)
      ? Response.json(list)
      : Response.json(SLOW_STEP, { status: 202 })
  const again = open()
  await again.play()
  await again.show()
  expect(asked).toHaveLength(2)
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/first',
    sources: [1, 2],
  })
  expect(again.player().copies.spent).toEqual([])
})

it('the film goes on while the server cannot be reached', async () => {
  await watchedUntil(620)
  resolver = () => Promise.reject(new TypeError('offline'))
  const again = open()
  await again.play()
  await again.show()
  expect(again.player().source?.url).toBe('https://link.example/first')
  expect(again.player().failure).toBeUndefined()
})

it('another audio preference, profile or an explicit choice searches', async () => {
  await watchedUntil(620)
  for (const props of [
    { ...film, person: 'ana' },
    { ...film, profile: { ...film.profile, preferredAudioLanguage: 'de' } },
  ]) {
    resolver = never
    const other = open(props)
    act(() => void other.player().play(0))
    expect(other.player().source).toBeUndefined()
    await other.leave()
  }
})

// The server knows a file that plays by itself here (#3317).
const ALONE = 'c'.repeat(64)
const alone = {
  ...answer('https://link.example/alone'),
  fileId: ALONE,
  download: 'D3',
  remaining: 1,
  selfSufficient: true,
}
/** What the browser keeps of the title: its file, and the choices in it. */
function lastPlay(changes: object = {}) {
  const key = Object.keys(localStorage).find((k) =>
    k.startsWith('finder:last:'),
  )!
  const kept = JSON.parse(localStorage.getItem(key)!) as {
    fileId: string
    picked?: boolean
    subtitles?: string
  }
  const last = { ...kept, ...changes }
  localStorage.setItem(key, JSON.stringify(last))
  return last
}
/** The title resumed, with nothing on the screen until `respond`. */
async function resumed() {
  let respond!: (body: object) => Promise<void>
  resolver = () =>
    new Promise((resolve) => {
      respond = (body) => act(async () => resolve(Response.json(body)))
    })
  const again = open()
  await again.play()
  return { ...again, respond: (body: object) => respond(body) }
}

it('before its first frame, a resume moves to the file that plays by itself, at the same minute and with her subtitle', async () => {
  await watchedUntil(620)
  lastPlay({ subtitles: 'es' })
  const again = await resumed()
  // Nothing waits for the server: the link she had opens meanwhile.
  expect(again.player().source?.url).toBe('https://link.example/first')
  await again.respond(alone)
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/alone',
    fileId: ALONE,
    selfSufficient: true,
    container: 'direct',
  })
  await again.show()
  expect(again.video.currentTime).toBe(620)
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({
    audio: film.profile.preferredAudioLanguage,
    preferredFile: FILE,
  })
  await again.leave()
  expect(lastPlay()).toMatchObject({ fileId: ALONE, subtitles: 'es' })
  // The next resume starts from it, with no word to the converter.
  const next = await resumed()
  expect(next.player().source).toMatchObject({
    fileId: ALONE,
    selfSufficient: true,
  })
})

it('beside the Motor, a resume stays on its file (#6014)', async () => {
  await watchedUntil(620)
  localStorage.setItem('finder-motor', '1')
  localStorage.setItem('finder-motor-remux', '1')
  const server = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
    url.startsWith('http://127.0.0.1')
      ? Response.json({ service: 'filmes-motor', ready: true, remux: true })
      : server(url, init),
  )
  const again = await resumed()
  await again.respond(alone)
  expect(asked[0]).toMatchObject({ motor: true })
  expect(again.player().source?.fileId).toBe(FILE)
})

it('a resume that moved gets the files of the addons still searching too', async () => {
  await watchedUntil(620)
  const again = await resumed()
  await again.respond({ ...alone, more: true })
  expect(asked.map(({ list }) => list)).toEqual([undefined, true])
  await again.respond({
    sources: [1, 2, 3],
    sourceDetails: [
      { next: 1, fileId: ALONE, audio: ['pt-BR'] },
      { next: 2, fileId: FILE, audio: ['pt-BR'] },
      { next: 3, fileId: 'd'.repeat(64), audio: ['pt-BR'] },
    ],
  })
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/alone',
    next: 1,
    sources: [1, 2, 3],
  })
})

it('after the first frame nothing switches, and the next resume starts from the better file', async () => {
  await watchedUntil(620)
  const again = await resumed()
  await again.show()
  await again.respond(alone)
  expect(again.player().source?.url).toBe('https://link.example/first')
  again.video.currentTime = 700
  await again.leave()
  const next = await resumed()
  expect(next.player().source?.url).toBe('https://link.example/alone')
  await next.show()
  expect(next.video.currentTime).toBe(700)
})

it('a better file that does not play gives way to the last one', async () => {
  await watchedUntil(620)
  const again = await resumed()
  await again.respond(alone)
  resolver = ({ expectedFile = FILE }) =>
    expectedFile === FILE
      ? Response.json(answer('https://link.example/second'))
      : Response.json({ error: 'no_source' }, { status: 404 })
  await act(() => again.player().play(1, true))
  for (const { failedFiles } of asked.slice(1))
    expect(failedFiles).toContain(ALONE)
  expect(again.player().source?.url).toBe('https://link.example/second')
  await again.show()
  expect(again.video.currentTime).toBe(620)
})

it('a better file Real-Debrid refuses leaves the last one playing, with its list', async () => {
  await watchedUntil(620)
  resolver = ({ failedFiles }) =>
    (failedFiles as string[]).includes(ALONE)
      ? Response.json(answer('https://link.example/second'))
      : Response.json({
          advance: {
            fileId: ALONE,
            next: 1,
            remaining: 1,
            reason: 'file_restricted',
          },
        })
  const again = open()
  await again.play()
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/first',
    sources: [1, 2],
  })
})

it('the file she picked stays, though it moves to its own link when that plays by itself', async () => {
  await watchedUntil(620)
  lastPlay({ picked: true })
  const again = await resumed()
  expect(asked[0]).toMatchObject({ preferredFile: FILE, pickedFile: true })
  await again.respond(alone)
  expect(again.player().source?.url).toBe('https://link.example/first')
  await again.show()
  await again.leave()
  expect(lastPlay().picked).toBe(true)
  const next = await resumed()
  expect(next.player().source?.url).toBe('https://link.example/first')
  await next.respond({ ...alone, fileId: FILE })
  expect(next.player().source).toMatchObject({
    fileId: FILE,
    selfSufficient: true,
  })
})

it('with the Extension, the last file starts as it did', async () => {
  await watchedUntil(620)
  const again = await resumed()
  await again.show()
  await again.respond(alone)
  await again.leave()
  document.documentElement.dataset.finderExtension = '1.0'
  const next = await resumed()
  expect(next.player().source?.url).toBe('https://link.example/first')
  expect(next.player().source?.selfSufficient).toBeUndefined()
})

it('tells the server the key of the kept link that plays, and no list of files (#3620)', async () => {
  resolver = () =>
    Response.json({
      ...answer('https://link.example/first'),
      debridRef: 'opaque',
    })
  await watchedUntil(620)
  const again = await resumed()
  await again.respond({ ...answer('https://link.example/x'), more: true })
  expect(asked.map(({ list, keptRef }) => [list, keptRef])).toEqual([
    [undefined, 'opaque'],
    [true, undefined],
  ])
})

it('a kept Real-Debrid link the converter gives nothing of asks the server for its own path, and not her (#3620)', async () => {
  const file = { download: 'DOWNLOAD1', debridRef: 'opaque' }
  const path = (name: string) => ({
    ...answer('https://link.example/' + name),
    ...file,
    proxy: '/api/video/' + name,
  })
  resolver = () => Response.json(path('first'))
  await watchedUntil(620)
  expect(JSON.stringify(localStorage)).not.toContain('/api/video/')
  resolver = never
  const again = open()
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/first')
  expect(again.player().source?.proxy).toBeUndefined()
  resolver = () => Response.json(path('second'))
  await act(
    async () => void (await again.player().fileStart().another('pt-BR')),
  )
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/second',
    proxy: '/api/video/second',
  })
  expect(again.player().askedFirst).toBeUndefined()
})

it('asks the conversion with the reference the file came with, from the kept link too (#3450)', async () => {
  const conversions: Body[] = []
  const served = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('conversao'))
      conversions.push(JSON.parse(init.body as string) as Body)
    return served(url, init)
  })
  const file = { download: 'DOWNLOAD1', debridRef: 'opaque' }
  resolver = () =>
    Response.json({ ...answer('https://link.example/first'), ...file })
  const converts = async ({ player }: ReturnType<typeof open>) => {
    conversions.length = 0
    await act(async () => void (await player().source!.converted!.about()))
    expect(conversions).toEqual([expect.objectContaining(file)])
  }
  const first = open()
  await first.play()
  await converts(first)
  await first.show()
  first.video.currentTime = 620
  await first.leave()
  resolver = never
  const again = open()
  await again.play()
  await converts(again)
})

// "Se ele está em outro idioma, os arquivos no idioma pedido vêm antes" (#2705):
// what played by itself in another language does not start before the server
// was asked for hers.
const HERS = 'b'.repeat(64)
type Listed = { fileId: string; audio: string[]; toFetch?: true }
const hers: Listed = { fileId: HERS, audio: ['pt-BR'] }
/** The film played from `audio`, in a list with `others`. */
const played = (others: Listed[], audio = ['en'], originalAudio = ['en']) => ({
  ...answer('https://link.example/first'),
  audio,
  originalAudio,
  sourceDetails: [{ fileId: FILE, audio }, ...others].map((file, at) => ({
    ...file,
    next: at + 1,
  })),
})
const asking = (preferredAudioLanguage: string, title: string) => ({
  ...film,
  film: title,
  profile: { ...film.profile, preferredAudioLanguage },
})
let titles = 0
/** The page forgets what each title listed, as one opened later does. */
const another = () => `tt97${String(++titles).padStart(5, '0')}`

it.each([
  { what: 'one in hers is ready', others: [hers] },
  {
    what: 'one in hers has to be downloaded',
    others: [{ ...hers, toFetch: true as const }],
  },
  { what: 'one names no language', others: [{ fileId: HERS, audio: [] }] },
  {
    what: 'the original she asks for is another',
    others: [hers],
    wanted: 'original',
    original: ['pt'],
  },
])(
  'does not start by itself in another language while $what',
  async ({ others, wanted = 'pt-BR', original }) => {
    const props = asking(wanted, another())
    resolver = () => Response.json(played(others, ['en'], original))
    await watchedUntil(40, props)
    resolver = () =>
      Response.json({
        ...played(others, ['en'], original),
        url: 'https://link.example/hers',
        fileId: HERS,
        next: 2,
        audio: ['pt-BR'],
      })
    const again = open(props)
    await again.play()
    expect(again.player().source?.fileId).toBe(HERS)
    // The server looks for her language, and may still go back to that file.
    expect(asked[0]).toMatchObject({ preferredFile: FILE })
    expect(asked[0]!.pickedFile).toBeUndefined()
  },
)

it.each([
  { what: 'in her language too', audio: ['en', 'pt'], others: [hers] },
  { what: 'that names no language', audio: [], others: [hers] },
  {
    what: 'of a title with none in hers',
    audio: ['en'],
    others: [{ fileId: HERS, audio: ['es'] }],
  },
])('starts at once from one $what', async ({ audio, others }) => {
  const props = asking('pt-BR', another())
  resolver = () => Response.json(played(others, audio))
  await watchedUntil(40, props)
  resolver = () => new Promise(() => {})
  const again = open(props)
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/first')
})

const foundHers = () => ({
  ...played([hers]),
  url: 'https://link.example/hers',
  fileId: HERS,
  next: 2,
  audio: ['pt-BR'],
})

it.each([
  { what: 'this page listed no file of the title', others: [hers] },
  {
    what: 'an addon has still to answer',
    others: [{ fileId: HERS, audio: ['es'] }],
    more: true,
  },
])(
  'the link alone does not say that no other file has hers: $what',
  async ({ others, more }) => {
    const props = asking('pt-BR', another())
    resolver = () => Response.json({ ...played(others), more })
    await watchedUntil(40, props)
    // As in a page that was loaded again: it remembers some titles only.
    for (let i = 0; i < (more ? 0 : 9); i++)
      await watchedUntil(1, asking('pt-BR', another()))
    resolver = () => Response.json(foundHers())
    const again = open(props)
    await again.play()
    expect(again.player().source?.fileId).toBe(HERS)
    expect(asked[0]).toMatchObject({ preferredFile: FILE })
  },
)

/** The page is loaded again: of the title, only what the browser stored is left,
 * here under another name, of which this page listed nothing. */
function loadedAgain(from: string, to: string) {
  const keys = Array.from({ length: localStorage.length }, (_, i) =>
    localStorage.key(i)!,
  )
  const stored = keys.map((key) => [key, localStorage.getItem(key)!] as const)
  localStorage.clear()
  for (const [key, value] of stored)
    localStorage.setItem(key.replaceAll(from, to), value.replaceAll(from, to))
}

it.each([
  { what: 'one in hers is ready', others: [hers] },
  {
    what: 'one in hers has to be downloaded',
    others: [{ ...hers, toFetch: true as const }],
  },
  { what: 'one names no language', others: [{ fileId: HERS, audio: [] }] },
  {
    what: 'the file said hers, and its tracks lack it (#4891)',
    others: [hers],
    says: ['pt-BR'],
    tracks: ['en'],
  },
])(
  'after the page is loaded again, the server is asked first: $what',
  async ({ others, says, tracks }) => {
    const [before, after] = [another(), another()]
    resolver = () => Response.json(played(others, says))
    await watchedUntil(40, asking('pt-BR', before), tracks)
    loadedAgain(before, after)
    resolver = () => Response.json(foundHers())
    const again = open(asking('pt-BR', after))
    await again.play()
    expect(again.player().source?.fileId).toBe(HERS)
    await again.leave()
  },
)

it('starts over in her language too, after the page is loaded again', async () => {
  const [before, after] = [another(), another()]
  resolver = () => Response.json(played([hers]))
  await watchedUntil(40, asking('pt-BR', before))
  loadedAgain(before, after)
  resolver = () => Response.json(foundHers())
  const again = open(asking('pt-BR', after))
  await act(() => again.player().restart())
  expect(again.player().source?.fileId).toBe(HERS)
  expect(asked[0]!.resolution).toBeUndefined()
})

it('plays the one in another language when nobody answers', async () => {
  const props = asking('pt-BR', another())
  resolver = () => Response.json(played([hers]))
  await watchedUntil(40, props)
  resolver = () => Promise.reject(new TypeError('off'))
  const again = open(props)
  await again.play()
  expect(asked.length).toBeGreaterThan(0)
  expect(again.player().source?.fileId).toBe(FILE)
  expect(again.player().failure).toBeUndefined()
})

// An anime has a voice of its own (#4203), and each episode its own link.
const JAPANESE: Listed = { fileId: HERS, audio: ['ja'] }
const animeEpisode = (title: string, number: number, animeAudio: string) => ({
  ...asking('es', title),
  details: { anime: true, title: 'Anime' },
  episode: {
    episodeId: `${title}0${number}`,
    season: 1,
    episode: number,
    code: `S1E${number}`,
  },
  profile: {
    ...film.profile,
    preferredAudioLanguage: 'es',
    animeAudio,
  },
})

it.each([
  { animeAudio: 'subtitled', audio: 'original', mine: 'ja' },
  { animeAudio: 'dubbed', audio: 'pt-BR', mine: 'pt-BR' },
])(
  'an episode of an anime, $animeAudio, starts from its own link, and the next one asks for its own',
  async ({ animeAudio, audio, mine }) => {
    const title = another()
    const others = [{ fileId: HERS, audio: ['es'] }]
    resolver = () => Response.json(played(others, [mine], ['ja']))
    await watchedUntil(40, animeEpisode(title, 1, animeAudio))
    resolver = never
    const next = open(animeEpisode(title, 2, animeAudio))
    await act(async () => {})
    expect(next.player().source).toBeUndefined()
    expect(asked[0]).toMatchObject({ audio, episodeId: `${title}02` })
    expect(asked[0]!.preferredFile).toBeUndefined()
    await next.leave()
    const again = open(animeEpisode(title, 1, animeAudio))
    await act(async () => {})
    expect(again.player().source?.url).toBe('https://link.example/first')
  },
)

it.each([JAPANESE, { ...JAPANESE, toFetch: true as const }])(
  'an anime with subtitles, whose last play was a dub by itself, asks for the original first (%o)',
  async (original) => {
    const props = animeEpisode(another(), 1, 'subtitled')
    const listed = played([original], ['en'], ['ja'])
    resolver = () => Response.json(listed)
    await watchedUntil(40, props)
    resolver = () =>
      Response.json({
        ...listed,
        url: 'https://link.example/hers',
        fileId: HERS,
        next: 2,
        audio: ['ja'],
      })
    const again = open(props)
    await act(async () => {})
    expect(again.player().source?.fileId).toBe(HERS)
    expect(asked[0]).toMatchObject({ audio: 'original', preferredFile: FILE })
    expect(asked[0]!.pickedFile).toBeUndefined()
  },
)
