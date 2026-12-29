// @vitest-environment happy-dom
// A file in her language that the debrid has to download (#4669): the player on
// the site waits for it, says so, and never starts another language by itself.
import {
  PREPARATION_CHOICES,
  preparingNote,
  UNKNOWN_PREPARATION,
} from '@filmes/finder/preparation-words'
import {
  useCountdown,
  usePlayer,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { declineMotor } from '@filmes/finder/local-service'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'

type Body = {
  waits?: boolean
  pressed?: true | string
  list?: boolean
  step?: boolean
  manual?: boolean
  from: number
  failedFiles: string[]
  audio: string
  requestedAudio?: string
  exactQuality?: number
  expectedFile?: string
}
type File = {
  next: number
  fileId: string
  resolution: number
  audio: string[]
  toFetch?: true
}
const id = (letter: string) => letter.repeat(64)
const row = (
  letter: string,
  resolution: number,
  audio: 'pt-BR' | 'en' | 'ja',
  toFetch?: true,
) => ({ fileId: id(letter), resolution, audio: [audio], toFetch })
/** The files as the server numbers them. */
const listing = (...rows: ReturnType<typeof row>[]): File[] =>
  rows.map((file, index) => ({ ...file, next: index + 1 }))

let files: File[]
/** What the debrid began to download, by letter. */
let downloads: Set<string>
/** What the server says of a download at each look; none gets no answer. */
let look: { unsure?: true; unknown?: true } | undefined
/** How long a look that gets no answer takes. */
let takes: number
/** Whether what comes after that is an answer all the same. */
let late: boolean
let asked: Body[]
/** Where Continuar has the film, in ms, as the server keeps it. */
let place: number

/** The order of `placeIn`: her language, what is ready, down from the quality
 * she picked and then up. */
function ranked({ exactQuality: exact, requestedAudio, ...body }: Body) {
  const wanted = body.audio === 'original' ? 'ja' : body.audio
  const place = ({ audio, toFetch, resolution, next }: File) => {
    const height =
      !exact || resolution <= exact
        ? (exact ?? 0) - resolution
        : 9999 + resolution
    return [
      Number(audio[0] !== wanted),
      Number(toFetch === true),
      exact ? height : 0,
      next,
    ]
  }
  return files
    .filter(({ audio }) => !requestedAudio || audio[0] === requestedAudio)
    .toSorted((a, b) => {
      const [one, other] = [place(a), place(b)]
      const at = one.findIndex((part, i) => part !== other[i])
      return at < 0 ? 0 : one[at]! - other[at]!
    })
}

async function resolve(body: Body) {
  asked.push(body)
  if (!look && takes) await new Promise((over) => setTimeout(over, takes))
  const found = body.manual
    ? files[body.from]
    : ranked(body).find(({ fileId }) => !body.failedFiles.includes(fileId))
  const list = {
    sources: files.map(({ next }) => next),
    sourceDetails: files,
  }
  if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
  const { fileId, next, toFetch, ...rest } = found
  if (!toFetch)
    return Response.json({
      ...rest,
      ...list,
      fileId,
      next,
      url: 'https://link.example/' + fileId[0],
    })
  downloads.add(fileId[0]!)
  if (!look && !late) throw new TypeError('Failed to fetch')
  if (body.manual)
    return Response.json(
      {
        error: 'preparing',
        fileId,
        failures: { [fileId]: 'preparing' },
        ...look,
      },
      { status: 409 },
    )
  const advance = { fileId, next, reason: 'preparing', remaining: 0, ...look }
  return Response.json({ advance, ...list }, { status: 202 })
}
/** The download of `letter` is over. */
function ready(letter: string) {
  files = files.map((file) =>
    file.fileId === id(letter) ? { ...file, toFetch: undefined } : file,
  )
}

beforeEach(() => {
  localStorage.clear()
  files = listing(row('b', 1080, 'pt-BR', true), row('a', 1080, 'en'))
  downloads = new Set()
  look = {}
  takes = 0
  late = false
  asked = []
  place = 0
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as Body & {
      position?: number
    }
    if (url.endsWith('resolver')) return resolve(body)
    if (url.endsWith('posicao')) place = body.position ?? place
    return Response.json({ position: place, revisions: [1] })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const MINUTE = 60_000
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const begin = (what: () => unknown) => act(async () => void what())

function element(time = 0, paused = false) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4 },
    paused: { value: paused, configurable: true },
    currentTime: { value: time, writable: true },
    textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
  })
  return video
}

function open(more: Partial<FilmPlayerProps> = {}) {
  const profile = { ...film.profile, maxResolution: 2160 }
  const { result } = renderHook(() =>
    usePlayer({ ...film, profile, ...more }, () => {}),
  )
  const player = () => result.current
  return {
    player,
    file: () => player().source?.fileId?.[0],
    choose: (choice: 'again' | 'next') =>
      begin(() => player().preparation!.choose(choice)),
  }
}

/** The film plays, 40 s in. */
async function playing(paused = false) {
  const page = open()
  const { player } = page
  await begin(() => player().play(0))
  const video = element(0, paused)
  await begin(() => player().attach(video))
  await begin(() => player().loaded(video))
  await begin(() => player().recovered())
  video.currentTime = 40
  asked = []
  return {
    ...page,
    video,
    said: () => player().pick?.told,
    beside: () => player().replacement?.source.fileId?.[0],
    opens: () => begin(() => player().replacement!.check(element())),
  }
}

it.each([undefined, { episodeId: 'tt1', season: 1, episode: 2, code: 'S1E2' }])(
  'the first start waits for as long as it takes, asks every 10 s, and plays in her language by itself (%o)',
  async (episode) => {
    const { player, file } = open({ episode })
    // An episode starts as its player opens.
    if (!episode) await begin(() => player().play(0))
    await pass(0)
    expect(player().recovering).toBe(preparingNote('opens', !!episode))
    await pass(30 * MINUTE)
    expect(player().recovering).toBe(preparingNote('opens', !!episode))
    expect(player().pending).toBe(true)
    expect(player().failure).toBeUndefined()
    expect(asked).toHaveLength(181)
    expect(asked.every(({ waits }) => waits === true)).toBe(true)
    // Nothing is left out while it is waited for, so nothing takes its turn.
    expect(asked.flatMap(({ failedFiles }) => failedFiles)).toEqual([])
    // Her press covers the one file it led to.
    expect(asked.map(({ pressed }) => pressed)).toEqual([
      true,
      ...Array.from({ length: 180 }, () => id('b')),
    ])
    ready('b')
    await pass(10_000)
    expect(file()).toBe('b')
    expect(player().recovering).toBe('')
    expect(downloads).toEqual(new Set('b'))
  },
)

it.each([
  { animeAudio: 'dubbed', audio: 'pt-BR', hers: 'pt-BR', other: 'ja' },
  { animeAudio: 'subtitled', audio: 'original', hers: 'ja', other: 'pt-BR' },
] as const)(
  'an anime, $animeAudio, waits for its own voice with another ready, and so does its next episode (#4203)',
  async ({ animeAudio, audio, hers, other }) => {
    const episode = (number: number) => ({
      film: 'tt9050703',
      details: { anime: true, title: 'Anime' },
      episode: {
        episodeId: `tt905073${number}`,
        season: 1,
        episode: number,
        code: `S1E${number}`,
      },
      // Films stay in Spanish.
      profile: { ...film.profile, preferredAudioLanguage: 'es', animeAudio },
    })
    for (const number of [1, 2]) {
      files = listing(row('b', 1080, hers, true), row('a', 1080, other))
      asked = []
      const { player, file } = open(episode(number))
      await pass(MINUTE)
      expect(player().recovering).toBe(preparingNote('opens', true))
      expect(file()).toBeUndefined()
      expect(asked).toHaveLength(7)
      expect(new Set(asked.map((body) => body.audio))).toEqual(new Set([audio]))
      ready('b')
      await pass(10_000)
      expect(file()).toBe('b')
      cleanup()
    }
  },
)

it('leaving the wait ends the looks', async () => {
  const { player } = open()
  await begin(() => player().play(0))
  await pass(20_000)
  expect(asked).toHaveLength(3)
  await begin(() => player().stopRecovery(false))
  await pass(5 * MINUTE)
  expect(asked).toHaveLength(3)
  expect(player().pending).toBe(false)
  expect(player().source).toBeUndefined()
})

it.each(['the server says so', 'no look gets an answer'])(
  'once nobody can tell, as %s, she chooses, and no language changes by itself',
  async (why) => {
    const { player, file, choose } = open()
    const lost = why === 'no look gets an answer'
    await begin(() => player().play(0))
    look = lost ? undefined : { unsure: true }
    // As long as it may still come, she is not asked.
    await pass(MINUTE)
    expect(player().preparation).toBeUndefined()
    expect(player().recovering).toBe(preparingNote('opens'))
    if (!lost) look = { unknown: true }
    await pass(MINUTE)
    expect(player().preparation).toBeDefined()
    expect(player().recovering).toBe(UNKNOWN_PREPARATION)
    const looks = asked.length
    await pass(10 * MINUTE)
    expect(asked).toHaveLength(looks)
    expect(file()).toBeUndefined()
    // "Tentar novamente" looks again, for the same download.
    look = {}
    await choose('again')
    await pass(0)
    expect(asked).toHaveLength(looks + 1)
    expect(asked.at(-1)).toMatchObject({ failedFiles: [], pressed: true })
    expect(player().preparation).toBeUndefined()
    expect(player().recovering).toBe(preparingNote('opens'))
    look = { unknown: true }
    await pass(10_000)
    // "Próxima fonte" may be in another language: she asks for it.
    await choose('next')
    await pass(0)
    expect(asked.at(-1)).toMatchObject({
      failedFiles: [id('b')],
      pressed: true,
    })
    expect(file()).toBe('a')
    expect(PREPARATION_CHOICES.next).toBe('Próxima fonte')
  },
)

const TIMEOUT = MINUTE
it('looks that take all of their time have her asked once 2 minutes went by with no answer', async () => {
  const { player, choose } = open()
  await begin(() => player().play(0))
  await pass(10 * MINUTE)
  look = undefined
  takes = TIMEOUT
  // The first two of them, each 10 s after what came before.
  await pass(2 * (10_000 + TIMEOUT) - 1000)
  expect(player().recovering).toBe(preparingNote('opens'))
  await pass(1000)
  expect(player().recovering).toBe(UNKNOWN_PREPARATION)
  const looks = asked.length
  await pass(30 * MINUTE)
  expect(asked).toHaveLength(looks)
  // It has the same from her press.
  await choose('again')
  await pass(TIMEOUT + 10_000 + TIMEOUT - 1000)
  expect(player().recovering).toBe(preparingNote('opens'))
  expect(asked).toHaveLength(looks + 2)
  await pass(1000)
  expect(player().recovering).toBe(UNKNOWN_PREPARATION)
})

it('her press has the 2 minutes when it was the server that had her asked too', async () => {
  const { player, choose } = open()
  await begin(() => player().play(0))
  look = { unknown: true }
  await pass(10_000)
  expect(player().recovering).toBe(UNKNOWN_PREPARATION)
  await pass(5 * MINUTE)
  look = undefined
  takes = TIMEOUT
  await choose('again')
  await pass(TIMEOUT + 10_000 + TIMEOUT - 1000)
  expect(player().recovering).toBe(preparingNote('opens'))
  await pass(1000)
  expect(player().recovering).toBe(UNKNOWN_PREPARATION)
})

it('an answer between those starts the 2 minutes again, and the wait goes on', async () => {
  const { player } = open()
  await begin(() => player().play(0))
  takes = TIMEOUT
  for (let turn = 0; turn < 5; turn++) {
    look = undefined
    await pass(10_000 + TIMEOUT)
    look = {}
    await pass(10_000)
    expect(player().recovering).toBe(preparingNote('opens'))
  }
})

it('leaving during a look ends the wait: nothing starts by what comes of it', async () => {
  const { player, file } = open()
  await begin(() => player().play(0))
  look = undefined
  takes = 30_000
  late = true
  await pass(20_000)
  const looks = asked.length
  await begin(() => player().stopRecovery(false))
  ready('b')
  await pass(10 * MINUTE)
  expect(asked).toHaveLength(looks)
  expect(file()).toBeUndefined()
  expect(player().pending).toBe(false)
  expect(player().preparation).toBeUndefined()
})

it('her press goes with every look until one is answered', async () => {
  const { player, choose } = open()
  await begin(() => player().play(0))
  look = { unknown: true }
  await pass(10_000)
  expect(player().recovering).toBe(UNKNOWN_PREPARATION)
  const looks = asked.length
  look = undefined
  await choose('again')
  await pass(20_000)
  look = {}
  await pass(20_000)
  expect(asked.slice(looks).map(({ pressed }) => pressed)).toEqual([
    ...Array.from({ length: 4 }, () => true),
    id('b'),
  ])
})

it('after a file of hers breaks, one download is waited for: no other starts, nor the one in English', async () => {
  files = listing(
    row('c', 720, 'pt-BR'),
    row('b', 1080, 'pt-BR', true),
    row('d', 2160, 'pt-BR', true),
    row('a', 1080, 'en'),
    row('e', 720, 'en'),
  )
  const { player, file } = open()
  await begin(() => player().play(0))
  await pass(0)
  expect(file()).toBe('c')
  asked = []
  await begin(() => player().play(1, true))
  await pass(MINUTE)
  expect(player().recovering).toBe(preparingNote('opens'))
  expect([...downloads]).toEqual(['b'])
  // The play goes on to it by itself: she did not press for it.
  expect(asked.filter(({ pressed }) => pressed !== undefined)).toEqual([])
  expect(
    asked.filter(
      ({ manual, from }) => manual && files[from]!.audio[0] === 'en',
    ),
  ).toEqual([])
  ready('b')
  await pass(10_000)
  expect(file()).toBe('b')
})

it.each([false, true])(
  'a quality that has to be downloaded is waited for past the minute, over the film, and takes its place (paused: %s)',
  async (paused) => {
    files = listing(
      row('c', 720, 'pt-BR'),
      row('b', 1080, 'pt-BR', true),
      row('a', 1080, 'en'),
    )
    const { player, video, said, beside, opens, file } = await playing(paused)
    const before = player().source
    await begin(() => player().chooseQuality(1080))
    await pass(20 * MINUTE)
    expect(said()).toEqual({
      button: '1080p',
      changing: true,
      notice: preparingNote(paused ? 'paused' : 'playing'),
    })
    expect(player().source).toBe(before)
    expect(player().recovering).toBe('')
    expect([video.currentTime, video.paused]).toEqual([40, paused])
    expect([...downloads]).toEqual(['b'])
    ready('b')
    await pass(10_000)
    expect(beside()).toBe('b')
    await opens()
    expect(file()).toBe('b')
    expect(player().source?.told).toBe('Tocando em 1080p.')
  },
)

it('a cancelled pick ends the looks, and the film stays', async () => {
  files = listing(row('c', 720, 'pt-BR'), row('b', 1080, 'pt-BR', true))
  const { player, said, file } = await playing()
  await begin(() => player().chooseQuality(1080))
  await pass(30_000)
  const looks = asked.length
  await begin(() => player().stopRecovery(false))
  ready('b')
  await pass(5 * MINUTE)
  expect(asked).toHaveLength(looks)
  expect(file()).toBe('c')
  expect(said()).toMatchObject({ changing: false, button: '720p' })
})

it('looks that tell nothing count in the minute of a pick', async () => {
  files = listing(row('c', 720, 'pt-BR'), row('b', 1080, 'pt-BR', true))
  const { player, said, file } = await playing()
  await begin(() => player().chooseQuality(1080))
  await pass(5 * MINUTE)
  look = { unsure: true }
  await pass(50_000)
  expect(said()?.changing).toBe(true)
  await pass(30_000)
  expect(said()).toMatchObject({
    changing: false,
    notice: '1080p não abriu. Continua em 720p.',
  })
  expect(file()).toBe('c')
})

it.each(['a quality', 'a source'])(
  'when nobody can tell how %s she picked goes, the film stays and it is said',
  async (what) => {
    files = listing(row('c', 720, 'pt-BR'), row('b', 1080, 'pt-BR', true))
    const { player, said, file } = await playing()
    look = { unknown: true }
    const quality = what === 'a quality'
    await begin(() =>
      quality ? player().chooseQuality(1080) : player().chooseSource(2),
    )
    await pass(5 * MINUTE)
    // In a quality the film itself has its turn first, which is no answer to her
    // press.
    expect(asked.map(({ pressed }) => pressed)).toEqual(
      quality ? [true, true] : [true],
    )
    expect(file()).toBe('c')
    const told = quality ? said()?.notice : player().failure?.message
    expect(told).toBe(
      UNKNOWN_PREPARATION +
        (quality
          ? ' 1080p não abriu. Continua em 720p.'
          : ' Fonte 2 não abriu. Continua na Fonte 1.'),
    )
    expect(player().pending).toBe(false)
  },
)

it.each(['en', undefined])(
  'a source she picked, or its voice (%s), is waited for as the film plays on',
  async (language) => {
    files = listing(row('c', 720, 'pt-BR'), row('b', 1080, 'en', true))
    const { player, said, beside } = await playing()
    await begin(() => player().chooseSource(2, language))
    await pass(10 * MINUTE)
    expect(said()?.notice).toBe(preparingNote('playing'))
    expect(new Set(asked.map(({ from }) => from))).toEqual(new Set([1]))
    // It is the file she tapped, at every look.
    expect(asked.map(({ pressed }) => pressed).slice(0, 2)).toEqual([
      true,
      id('b'),
    ])
    ready('b')
    await pass(10_000)
    expect(beside()).toBe('b')
  },
)

it('nothing is downloaded that would not take the place of the film', async () => {
  files = listing(
    row('c', 1080, 'pt-BR'),
    row('b', 480, 'pt-BR', true),
    row('a', 720, 'en'),
  )
  const { player, said, file } = await playing()
  await begin(() => player().chooseQuality(720))
  await pass(10_000)
  expect([...downloads]).toEqual([])
  expect(said()).toMatchObject({ changing: false })
  expect(file()).toBe('c')
})

it('the screen asks in words, and its buttons are the answers', async () => {
  // She said no to the Motor do filmes before (#4919): its card has a status too.
  declineMotor(localStorage)
  render(<FilmPlayer {...film} />)
  fireEvent.click(screen.getByRole('button', { name: 'Assistir filme' }))
  await pass(0)
  expect(screen.getByRole('status').textContent).toBe(preparingNote('opens'))
  expect(screen.queryByRole('button', { name: 'Próxima fonte' })).toBeNull()
  look = { unknown: true }
  await pass(10_000)
  expect(screen.getByRole('status').textContent).toBe(UNKNOWN_PREPARATION)
  const again = screen.getByRole('button', { name: PREPARATION_CHOICES.again })
  expect(
    [...again.parentElement!.children].map(({ textContent }) => textContent),
  ).toEqual(['Tentar novamente', 'Próxima fonte', 'Cancelar'])
  look = {}
  fireEvent.click(again)
  await pass(0)
  expect(screen.getByRole('status').textContent).toBe(preparingNote('opens'))
  const looks = asked.length
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await pass(MINUTE)
  expect(asked).toHaveLength(looks)
})

it.each([true, false])(
  'the next episode by the countdown is none that she pressed for (%s)',
  async (byItself) => {
    const next = { episode: 'tt2', season: 1, number: 3, code: 'S1E3' }
    const advance = vi.fn<(id: string) => void>()
    const { result, unmount } = renderHook(() =>
      useCountdown({ ...next, title: '' }, true, { ...film, advance }),
    )
    if (byItself) for (let s = 0; s < 10; s++) await pass(1000)
    else await begin(() => result.current.start())
    expect(advance).toHaveBeenCalledWith('tt2')
    unmount()
    asked = []
    open({ episode: { episodeId: 'tt2', season: 1, episode: 3, code: 'S1E3' } })
    await pass(10_000)
    expect(asked.map(({ pressed }) => pressed)).toEqual(
      byItself ? [undefined, undefined] : [true, id('b')],
    )
  },
)

it('an episode started over after the countdown opened it is her press, and so is the one after it', async () => {
  const next = { episode: 'tt2', season: 1, number: 3, code: 'S1E3', title: '' }
  const advance = vi.fn<(id: string) => void>()
  const { unmount } = renderHook(() =>
    useCountdown(next, true, { ...film, advance }),
  )
  for (let s = 0; s < 10; s++) await pass(1000)
  expect(advance).toHaveBeenCalledWith('tt2')
  unmount()
  const episode = { episodeId: 'tt2', season: 1, episode: 3, code: 'S1E3' }
  for (const restart of [1, undefined]) {
    asked = []
    open({ episode, restart })
    await pass(0)
    expect(asked[0]).toMatchObject({ pressed: true })
    cleanup()
  }
})

it.each([true, false])(
  'started over while a download is waited for, the film asks for nothing more and opens at its start (with a picture: %s)',
  async (picture) => {
    place = 620_000
    const { player, file } = open()
    await begin(() => player().play(0))
    await pass(0)
    expect(player().recovering).toBe(preparingNote('opens'))
    const looks = asked.length
    await begin(() => player().restart())
    await pass(0)
    expect(asked).toHaveLength(looks)
    expect(player().recovering).toBe(preparingNote('opens'))
    ready('b')
    await pass(10_000)
    expect(file()).toBe('b')
    const video = element()
    await begin(() => player().attach(video))
    await begin(() => player().loaded(video))
    expect(video.currentTime).toBe(0)
    if (picture) await begin(() => player().recovered())
    video.currentTime = 12
    await begin(() => player().leave())
    // The old place stays until the film plays again.
    expect(player().left?.position).toBe(picture ? 12_000 : 620_000)
    expect(place).toBe(picture ? 12_000 : 620_000)
  },
)

it('started over while another file is tried, the film goes to its start, and so does that file', async () => {
  files = listing(row('a', 1080, 'pt-BR'), row('b', 720, 'pt-BR'))
  const { player, video, said, beside, opens, file } = await playing()
  video.play = async () => {}
  await begin(() => player().chooseSource(2))
  expect(beside()).toBe('b')
  await begin(() => player().restart())
  expect(video.currentTime).toBe(0)
  expect(said()).toMatchObject({ changing: true })
  expect(beside()).toBe('b')
  await opens()
  expect(file()).toBe('b')
  const next = element(40)
  await begin(() => player().attach(next))
  await begin(() => player().loaded(next))
  expect(next.currentTime).toBe(0)
})

/** An earlier play read the tracks of `letter`, with none in her language
 * (#4891). */
const knownToLack = (letter: string) =>
  localStorage.setItem('finder:set-aside', id(letter) + ' pt')

it('a file known to lack her language is not waited for: another download of hers is, or what comes next plays', async () => {
  knownToLack('b')
  files = listing(
    row('b', 1080, 'pt-BR', true),
    row('c', 720, 'pt-BR', true),
    row('a', 1080, 'en'),
  )
  // Titles of their own: the page knows the files of neither yet.
  const first = open({ film: 'tt9000991' })
  await begin(() => first.player().play(0))
  await pass(0)
  expect(asked.map(({ failedFiles }) => failedFiles)).toEqual([[], [id('b')]])
  await pass(MINUTE)
  expect(first.player().recovering).toBe(preparingNote('opens'))
  expect(asked.at(-1)!.failedFiles).toEqual([id('b')])
  expect(first.file()).toBeUndefined()
  ready('c')
  await pass(10_000)
  expect(first.file()).toBe('c')
  // Nothing was read of what was waited for, so nothing is known of it.
  expect(localStorage.getItem('finder:set-aside')).toBe(id('b') + ' pt')
  cleanup()

  files = listing(row('b', 1080, 'pt-BR', true), row('a', 1080, 'en'))
  const second = open({ film: 'tt9000992' })
  await begin(() => second.player().play(0))
  await pass(0)
  expect(second.file()).toBe('a')
  expect(second.player().recovering).toBe('')
})

it('a quality she picks has every file of it, one known to lack her language too', async () => {
  knownToLack('b')
  files = listing(
    row('c', 720, 'pt-BR'),
    row('b', 1080, 'pt-BR', true),
    row('a', 1080, 'en'),
  )
  const { player, beside, opens, file } = await playing()
  expect(file()).toBe('c')
  await begin(() => player().chooseQuality(1080))
  await pass(20_000)
  expect([...downloads]).toEqual(['b'])
  expect(asked.flatMap(({ failedFiles }) => failedFiles)).not.toContain(id('b'))
  ready('b')
  await pass(10_000)
  expect(beside()).toBe('b')
  await opens()
  expect(file()).toBe('b')
})
