// @vitest-environment happy-dom
// A file whose tracks were read and lack the language asked for is left for
// last in the next plays (#4891), as in the app (#4865).
import {
  useEarlySources,
  usePlayer,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { receiveFailures } from '@filmes/finder/failure-report'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

type Body = Record<string, unknown> & {
  failedFiles?: string[]
  requestedAudio?: string
  expectedFile?: string
}
type Profile = FilmPlayerProps['profile']
type File = { id: string; audio: string[]; resolution?: number }

const MISLABELED = 'b'.repeat(64)
const GERMAN = 'd'.repeat(64)
const ENGLISH = 'a'.repeat(64)

/** The server's list: the mislabeled file leads it, and another is said to be
 * in German too. */
let files: File[]
/** What it says the title was made in; none when nobody knows. */
let original: string[] | undefined
/** What its country speaks, when nobody knows the original. */
let guess: string[] | undefined
/** The files that it lists and cannot give. */
let gone: string[]
/** Whether an addon has still to list its files. */
let more: boolean
let asked: Body[]

const german = (more: Partial<FilmPlayerProps> = {}, audio = 'de') => ({
  ...film,
  ...more,
  profile: { ...film.profile, preferredAudioLanguage: audio },
})

/** A play that asks for the original, in a title whose original nobody knows:
 * "Só estes" leaves German and English. */
const ofHers = (film: string, profile: Partial<Profile> = {}) => {
  const props = german({ film }, 'original')
  return {
    ...props,
    profile: {
      ...props.profile,
      audioLanguages: ['original', 'de', 'en'],
      onlyAudioLanguages: true,
      ...profile,
    },
  }
}

const says = (file: File, wanted: unknown) =>
  file.audio.includes(wanted as string)

function answer(body: Body) {
  const list = files.map(({ id, ...file }, at) => ({
    ...file,
    next: at + 1,
    fileId: id,
  }))
  const listing = {
    sources: list.map((f) => f.next),
    sourceDetails: list,
    originalAudio: original,
    guessedOriginal: guess,
    more,
  }
  if (body.list || body.refresh) return Response.json(listing)
  const left = files.filter(
    (f) =>
      !body.failedFiles?.includes(f.id) &&
      !gone.includes(f.id) &&
      (!body.requestedAudio || says(f, body.requestedAudio)),
  )
  const found = body.manual
    ? files.find((f) => f.id === body.expectedFile && !gone.includes(f.id))
    : (left.find((f) => body.pickedFile && f.id === body.preferredFile) ??
      left.find((f) => says(f, body.audio) && f.id === body.preferredFile) ??
      left.find((f) => says(f, body.audio)) ??
      left.find((f) => f.id === body.preferredFile) ??
      left[0])
  if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
  const at = files.indexOf(found)
  return Response.json({
    ...list[at],
    ...listing,
    url: 'https://link.example/' + found.id,
    remaining: left.length - 1,
  })
}

// happy-dom leaves the element's constants out.
Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })

beforeEach(() => {
  localStorage.clear()
  asked = []
  original = undefined
  guess = undefined
  more = false
  gone = []
  files = [
    { id: MISLABELED, audio: ['de'] },
    { id: GERMAN, audio: ['de'] },
    { id: ENGLISH, audio: ['en'] },
  ]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init!.body as string) as Body
    asked.push(body)
    return answer(body)
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A page of its own, played until the first frame. */
async function open(props: FilmPlayerProps) {
  asked = []
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  let detach: (() => void) | undefined
  const show = () =>
    act(async () => {
      detach = result.current.attach(video)
      Object.assign(video, { readyState: 4 })
      result.current.loaded(video)
      result.current.recovered()
    })
  await act(() => result.current.play(0))
  return {
    player: () => result.current,
    file: () => result.current.source?.fileId,
    show,
    /** The page read these tracks in the file that plays. */
    read: (languages: (string | undefined)[], duration = 6000) =>
      act(async () => {
        const { fileStart, source } = result.current
        fileStart(source!.fileId).read({
          tracks: languages.map((language) => ({ language })),
          duration,
        })
      }),
    leave: () =>
      act(async () => {
        detach?.()
        unmount()
      }),
  }
}

/** A play whose file turned out to have only `languages`. */
async function found(
  languages: (string | undefined)[],
  props: FilmPlayerProps = german(),
  duration?: number,
) {
  const page = await open(props)
  expect(page.file()).toBe(MISLABELED)
  await page.show()
  await page.read(languages, duration)
  await page.leave()
}

it('does not open it in the next play, on a new page', async () => {
  await found(['en'])
  const again = await open(german())
  expect(again.file()).toBe(GERMAN)
  expect(again.player().failure).toBeUndefined()
  expect(asked[0]!.failedFiles).toEqual([MISLABELED])
})

it('does not open it in a title whose list this page never saw', async () => {
  await found(['en'])
  const another = await open(german({ film: 'tt9000777' }))
  expect(another.file()).toBe(GERMAN)
  // The server would take the id of another title for a play that failed.
  expect(asked.map((body) => body.failedFiles)).toEqual([[], [MISLABELED]])
})

it('says it from the first request once the page of the title listed it', async () => {
  await found(['en'])
  const props = german({ film: 'tt9000778' })
  vi.useFakeTimers()
  renderHook(() => useEarlySources(props, false))
  await act(async () => void (await vi.advanceTimersByTimeAsync(1000)))
  vi.useRealTimers()
  await open(props)
  expect(asked.map((body) => body.failedFiles)).toEqual([[MISLABELED]])
})

it.each([
  { what: 'a track with no language', tracks: ['en', undefined] },
  { what: 'a track nobody named', tracks: ['en', 'und'] },
  { what: 'no track', tracks: [] },
  { what: 'the language', tracks: ['en', 'deu'] },
])('keeps nothing of a file with $what', async ({ tracks }) => {
  await found(tracks)
  expect((await open(german())).file()).toBe(MISLABELED)
})

it('keeps nothing of a video that is not as long as the film', async () => {
  const props = german({ details: { title: 'Ficção', duration: '1h40' } })
  await found(['en'], props, 60)
  expect((await open(props)).file()).toBe(MISLABELED)
})

it('keeps nothing of a file that broke', async () => {
  const page = await open(german())
  await act(() => page.player().play(1, true))
  await page.leave()
  expect((await open(german())).file()).toBe(MISLABELED)
})

it('opens it for another language', async () => {
  await found(['en'])
  files = [{ id: MISLABELED, audio: ['de', 'en'] }]
  const again = await open(german({}, 'en'))
  expect(again.file()).toBe(MISLABELED)
  expect(asked[0]!.failedFiles).toEqual([])
})

it('opens it when she picks it by hand, and in the plays after that', async () => {
  await found(['en'])
  const again = await open(german())
  await again.show()
  await act(async () => void again.player().chooseSource(1))
  await act(async () =>
    again.player().replacement!.check(document.createElement('video')),
  )
  expect(again.file()).toBe(MISLABELED)
  await again.show()
  await again.leave()
  expect((await open(german())).file()).toBe(MISLABELED)
})

it('brings it back, with no error, when no other file is left', async () => {
  files = [files[0]!]
  await found(['en'])
  localStorage.removeItem('finder:links')
  const again = await open(german())
  expect(again.file()).toBe(MISLABELED)
  expect(again.player().failure).toBeUndefined()
})

it('goes back to it, her last file, once no other has the language', async () => {
  files = [files[0]!, files[2]!]
  const props = german({ film: 'tt9000779' })
  await found(['en'], props)
  localStorage.removeItem('finder:links')
  const again = await open(props)
  expect(again.file()).toBe(MISLABELED)
  expect(asked[0]).toMatchObject({
    failedFiles: [MISLABELED],
    requestedAudio: 'de',
  })
})

it('brings it back when the others fail in the same play', async () => {
  files = files.slice(0, 2)
  await found(['en'])
  const again = await open(german())
  expect(again.file()).toBe(GERMAN)
  await act(() => again.player().play(2, true))
  expect(again.file()).toBe(MISLABELED)
  expect(again.player().failure).toBeUndefined()
})

it('brings it back when the last of the others stops for good, once', async () => {
  files = files.slice(0, 2)
  await found(['en'])
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  const again = await open(german())
  /** The video stands still for longer than the player waits. */
  const stalls = async (ms = 16_000) => {
    const video = document.createElement('video')
    video.load = () => {}
    Object.defineProperties(video, {
      readyState: { value: 2 },
      duration: { value: 6000 },
      paused: { value: false },
      buffered: { value: { length: 0 } },
    })
    let detach: (() => void) | undefined
    await act(async () => {
      detach = again.player().attach(video)
    })
    await act(async () => void vi.advanceTimersByTime(ms))
    await act(async () => detach?.())
  }
  expect(again.file()).toBe(GERMAN)
  await stalls()
  expect(again.file()).toBe(GERMAN)
  await stalls()
  expect(again.file()).toBe(MISLABELED)
  expect(again.player().failure).toBeUndefined()
  // No other is left now: it is waited for, and then the play ends.
  const before = asked.length
  await stalls()
  expect(again.player().failure).toBeUndefined()
  await stalls(120_000)
  expect(again.player().failure).toBeDefined()
  expect(asked).toHaveLength(before)
})

it.each([
  { what: 'the network', fails: () => Promise.reject(new TypeError('off')) },
  {
    what: 'the gateway',
    fails: () => Promise.resolve(new Response('<html>', { status: 502 })),
  },
])(
  'plays its kept link when $what gives no other file, and shows no error',
  async ({ fails }) => {
    await found(['en'])
    const site = fetch
    let searches = 0
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('resolver')) return site(url, init)
      searches++
      return fails()
    })
    const again = await open(german())
    expect(searches).toBeGreaterThan(0)
    expect(again.file()).toBe(MISLABELED)
    expect(again.player().failure).toBeUndefined()
    expect(again.player().pending).toBe(false)
    await again.leave()
  },
)

it('starts at once from its kept link when no other can have the language', async () => {
  files = [files[0]!, files[2]!]
  await found(['en'], german({ film: 'tt9000780' }))
  const again = await open(german({ film: 'tt9000780' }))
  expect(again.file()).toBe(MISLABELED)
  expect(asked.every((body) => !body.requestedAudio)).toBe(true)
})

/** #5256: the link is kept with the languages the title was made in. The server
 * has only the other file here: the kept one opens by its own link. */
it.each([
  { what: 'opens', tracks: ['de'], opened: MISLABELED },
  { what: 'does not open', tracks: ['en'], opened: GERMAN },
])(
  '$what a kept link whose tracks are $tracks when she asks for the original',
  async ({ tracks, opened }) => {
    original = ['de']
    const props = ofHers('tt9000787', { audioLanguages: ['original'] })
    await found(tracks, props)
    files = files.filter(({ id }) => id === GERMAN)
    const again = await open(props)
    expect(again.file()).toBe(opened)
    expect(again.player().failure).toBeUndefined()
  },
)

it('leaves one with none of her languages for last when nobody knows the original', async () => {
  const props = ofHers('tt9000783')
  await found(['fr'], props)
  const again = await open(props)
  expect(again.file()).toBe(GERMAN)
  expect(asked[0]!.failedFiles).toEqual([MISLABELED])
  expect(asked[0]!.requestedAudio).toBeUndefined()
})

it('brings one with none of her languages back once, with the end of today', async () => {
  files = files.slice(0, 2)
  const props = ofHers('tt9000784')
  await found(['fr'], props)
  const again = await open(props)
  expect(again.file()).toBe(GERMAN)
  await act(() => again.player().play(2, true))
  expect(again.file()).toBe(MISLABELED)
  expect(again.player().failure).toBeUndefined()
  await act(() => again.player().play(1, true))
  const end = again.player().failure
  expect(end).toBeDefined()
  await again.leave()
  // The same two files break in a browser that remembers nothing.
  localStorage.clear()
  const today = await open(props)
  expect(today.file()).toBe(MISLABELED)
  await act(() => today.player().play(1, true))
  expect(today.file()).toBe(GERMAN)
  await act(() => today.player().play(2, true))
  const { message, links } = today.player().failure!
  expect(message).toBe(end!.message)
  // VLC opens the last file, which is the other one.
  expect(links?.map(({ label }) => label)).toEqual(
    end!.links?.map(({ label }) => label),
  )
})

it('starts at once from its kept link when no other has any of her languages', async () => {
  files = [files[0]!, { id: ENGLISH, audio: ['fr'] }]
  const props = ofHers('tt9000785')
  await found(['fr'], props)
  const again = await open(props)
  expect(again.file()).toBe(MISLABELED)
  expect(again.player().failure).toBeUndefined()
  expect(asked.every((body) => !body.failedFiles?.length)).toBe(true)
})

it.each([
  { what: 'lacks only some of her languages', tracks: ['en'], profile: {} },
  {
    what: 'has none of hers, without "Só estes"',
    tracks: ['fr'],
    profile: { onlyAudioLanguages: false },
  },
])('opens one that $what', async ({ tracks, profile }) => {
  await found(tracks, ofHers('tt9000786'))
  const again = await open(ofHers('tt9000786', profile))
  expect(again.file()).toBe(MISLABELED)
})

it('leaves it for last when she asks for the language in Voz', async () => {
  await found(['en'])
  files.push({ id: 'e'.repeat(64), audio: ['de'] })
  const again = await open(german({}, 'en'))
  expect(again.file()).toBe(ENGLISH)
  await again.show()
  asked = []
  await act(async () => void again.player().chooseSource(1, 'de'))
  expect(asked[0]!.expectedFile).toBe(GERMAN)
})

it('does not ask the Motor for its torrent either', async () => {
  const site = fetch
  const created: string[] = []
  localStorage.setItem('finder-motor', '1')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/filmes'))
      return Response.json({ service: 'filmes-motor', ready: true })
    if (url.endsWith('/create')) {
      created.push(url.split('/').at(-2)!)
      return Response.json({ files: [{}] })
    }
    const response = await site(url, init)
    if (!url.endsWith('resolver') || !response.ok) return response
    const body = (await response.json()) as { fileId?: string }
    const infoHash = body.fileId?.slice(0, 40)
    const torrent = infoHash && { infoHash, fileIdx: 0, trackers: [] }
    return Response.json({ ...body, torrent, remux: true })
  })
  await found(['en'], german({ film: 'tt9000781' }))
  expect(created).toEqual([MISLABELED.slice(0, 40)])
  // Another title: the server's first answer still leads with it.
  const again = await open(german({ film: 'tt9000782' }))
  expect(again.file()).toBe(GERMAN)
  expect(created).toEqual([MISLABELED.slice(0, 40), GERMAN.slice(0, 40)])
})

it.each([
  { of: 'the file', src: 'https://link.example/' + MISLABELED, next: GERMAN },
  // It has only the track that plays.
  { of: 'a stream the page made', src: 'blob:1', next: MISLABELED },
])('hears what the browser lists of $of', async ({ src, next }) => {
  const page = await open(german())
  await page.show()
  const video = document.createElement('video')
  const audioTracks = Object.assign(new EventTarget(), {
    0: { language: 'en', enabled: true },
    length: 1,
  })
  Object.assign(video, { audioTracks })
  video.setAttribute('src', src)
  let detach: (() => void) | undefined
  await act(async () => {
    detach = page.player().attach(video)
  })
  for (const at of [0, 3])
    await act(async () => {
      video.currentTime = at
      page.player().track(video)
    })
  await act(async () => detach?.())
  await page.leave()
  expect((await open(german())).file()).toBe(next)
})

it('keeps only ids and languages', async () => {
  await found(['en'])
  expect(localStorage.getItem('finder:set-aside')).toBe(
    [MISLABELED + ' de', MISLABELED + ' +en'].join('\n'),
  )
})

/** The page's reader and hls.js say a file's voices before its picture. */
const voices = (page: Awaited<ReturnType<typeof open>>, ...tags: string[]) =>
  act(async () => {
    const tracks = tags.map((language, at) => ({
      language,
      kind: at ? 'alternative' : 'main',
    }))
    return page.player().playlistVoice(page.file(), tracks)
  })

describe('a file that names its voices and lacks the preferred language (#6130)', () => {
  const props = (film: string, more: Partial<Profile> = {}) => {
    const base = german({ film }, 'original')
    return {
      ...base,
      profile: { ...base.profile, fallbackAudioLanguage: 'en', ...more },
    }
  }
  beforeEach(() => void (original = ['de']))

  it('starts in the original, whatever its default is', async () => {
    const page = await open(props('tt9000801'))
    const { voice, leaves } = await voices(page, 'ru', 'en', 'de')
    expect(voice?.language).toBe('de')
    expect(leaves).toBeUndefined()
    expect(page.file()).toBe(MISLABELED)
  })

  it('starts in the dialogue, and not in a commentary that comes first', async () => {
    const page = await open(props('tt9000806'))
    const { voice } = await act(async () =>
      page.player().playlistVoice(page.file(), [
        { language: 'ru', label: 'Русский', kind: 'main' },
        { language: 'ger', label: 'Kommentar', kind: 'alternative' },
        { language: 'de-DE', label: 'Stereo', kind: 'alternative' },
      ]),
    )
    expect(voice?.label).toBe('Stereo')
  })

  it('gives its place to another before its picture', async () => {
    const page = await open(props('tt9000802'))
    expect(await voices(page, 'ru', 'en')).toEqual({ leaves: true })
    expect(page.file()).toBe(GERMAN)
    expect(page.player().failure).toBeUndefined()
  })

  it('stays when a voice of it says no language', async () => {
    const page = await open(props('tt9000803'))
    expect((await voices(page, 'ru', '')).leaves).toBeUndefined()
    expect(page.file()).toBe(MISLABELED)
  })

  it.each(['film', 'episode'])(
    'never retries a known dub of the %s when the original runs out',
    async (kind) => {
      files = [files[0]!]
      const title = props('tt9000850', { preferredAudioLanguage: 'original' })
      const page =
        kind === 'film'
          ? title
          : {
              ...title,
              episode: {
                season: 1,
                episode: 2,
                episodeId: title.film,
                code: 'S1E2',
              },
            }
      const first = await open(page)
      expect(await voices(first, 'ru', 'en')).toEqual({ leaves: true })
      expect(first.player().failure).toBeDefined()
      await first.leave()
      localStorage.removeItem('finder:links')
      const again = await open(page)
      expect(again.file()).toBeUndefined()
      expect(again.player().failure).toBeDefined()
    },
  )

  // An explicit preference for German still allows her configured fallback.
  const prefersGerman = (film: string, more: Partial<Profile> = {}) =>
    props(film, { preferredAudioLanguage: 'de', ...more })

  it('plays in her next language once no other file may have the original', async () => {
    files = [files[0]!]
    const page = await open(prefersGerman('tt9000804'))
    const { voice, leaves } = await voices(page, 'ru', 'en')
    expect(leaves).toBeUndefined()
    expect(voice?.language).toBe('en')
    expect(page.file()).toBe(MISLABELED)
  })

  it('with "Só estes", does not play in another language at all', async () => {
    files = [files[0]!]
    const page = await open(
      props('tt9000805', {
        audioLanguages: ['original'],
        onlyAudioLanguages: true,
      }),
    )
    expect(await voices(page, 'ru', 'en')).toEqual({ leaves: true })
    expect(page.player().failure).toBeDefined()
  })

  const LIARS = [1, 2, 3, 4, 5, 6].map((digit) => String(digit).repeat(64))
  const lie = () => (files = LIARS.map((id) => ({ id, audio: ['de'] })))
  const theOriginalAndEnglish = {
    audioLanguages: ['original', 'en'],
    onlyAudioLanguages: true,
  }

  describe.each([
    { what: 'any language after hers', more: {} },
    { what: '"Só estes"', more: theOriginalAndEnglish },
  ])('with $what', ({ more: hers }) => {
    it('goes back to the file it left that has her next language', async () => {
      files = files.slice(0, 2)
      const page = await open(prefersGerman('tt9000821', hers))
      expect((await voices(page, 'ru', 'en')).leaves).toBe(true)
      expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
      expect(page.file()).toBe(MISLABELED)
      const { voice, leaves } = await voices(page, 'ru', 'en')
      expect(leaves).toBeUndefined()
      expect(voice?.language).toBe('en')
      expect(page.player().failure).toBeUndefined()
    })

    it('goes back to it when the next one breaks', async () => {
      files = files.slice(0, 2)
      const page = await open(prefersGerman('tt9000822', hers))
      expect((await voices(page, 'ru', 'en')).leaves).toBe(true)
      await act(() => page.player().play(2, true))
      expect(page.file()).toBe(MISLABELED)
      expect((await voices(page, 'ru', 'en')).leaves).toBeUndefined()
      expect(page.player().failure).toBeUndefined()
    })

    it('goes back to the first of them, and to the next when that breaks', async () => {
      lie()
      files = files.slice(0, 3)
      const page = await open(prefersGerman('tt9000823', hers))
      await voices(page, 'ru', 'en')
      await voices(page, 'fr', 'en')
      await voices(page, 'ru', 'fr')
      expect(page.file()).toBe(LIARS[0])
      expect((await voices(page, 'ru', 'en')).leaves).toBeUndefined()
      await act(() => page.player().play(1, true))
      expect(page.file()).toBe(LIARS[1])
    })

    it('goes back only to those that have it, one after the other', async () => {
      lie()
      files = files.slice(0, 4)
      const page = await open(prefersGerman('tt9000830', hers))
      await voices(page, 'ru', 'fr')
      await voices(page, 'ru', 'en')
      await voices(page, 'fr', 'en')
      await voices(page, 'ru', 'fr')
      expect(page.file()).toBe(LIARS[1])
      expect((await voices(page, 'ru', 'en')).leaves).toBeUndefined()
      await act(() => page.player().play(2, true))
      expect(page.file()).toBe(LIARS[2])
      expect((await voices(page, 'fr', 'en')).leaves).toBeUndefined()
    })

    describe('goes back to the second that it left, and not to the first,', () => {
      const leavesTwo = async (
        film: string,
        episode = false,
        /** What the server can no longer give after the first. */
        lost: string[] = [],
      ) => {
        const page = await open({
          ...prefersGerman(film, hers),
          ...(episode && {
            episode: { season: 1, episode: 2, episodeId: film, code: 'S1E2' },
          }),
        })
        expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
        gone = lost
        expect((await voices(page, 'ru', 'en')).leaves).toBe(true)
        return page
      }
      const startsIn = async (page: Awaited<ReturnType<typeof open>>) => {
        const file = page.file()
        const { voice, leaves } = await voices(page, 'ru', 'en')
        const { failure } = page.player()
        return { file, language: voice?.language, leaves, failure }
      }
      const SECOND = { file: LIARS[1], language: 'en' }
      beforeEach(() => {
        lie()
        files = files.slice(0, 3)
      })

      it.each([
        ['a film', 'tt9000833', false],
        ['an episode', 'tt9000834', true],
      ])('when the third of %s breaks', async (_, film, episode) => {
        const page = await leavesTwo(film, episode)
        expect(page.file()).toBe(LIARS[2])
        await act(() => page.player().play(3, true))
        expect(await startsIn(page)).toEqual(SECOND)
      })

      it.each([
        ['a film', 'tt9000835', false],
        ['an episode', 'tt9000836', true],
      ])(
        'when the server cannot give the third of %s',
        async (_, film, episode) => {
          const page = await leavesTwo(film, episode, [LIARS[2]!])
          expect(await startsIn(page)).toEqual(SECOND)
        },
      )

      it.each([
        ['a film', 'tt9000837', false],
        ['an episode', 'tt9000838', true],
      ])(
        'when there is no third of %s and an addon has still to answer',
        async (_, film, episode) => {
          files = files.slice(0, 2)
          more = true
          const page = await leavesTwo(film, episode)
          expect(await startsIn(page)).toEqual(SECOND)
        },
      )

      it.each([
        ['a film', 'tt9000839', false],
        ['an episode', 'tt9000840', true],
      ])(
        'but to the first when the second of %s is gone too',
        async (_, film, episode) => {
          const page = await leavesTwo(film, episode)
          gone = [LIARS[1]!, LIARS[2]!]
          await act(() => page.player().play(3, true))
          // With "Só estes", nothing that the first has may play.
          const only = 'onlyAudioLanguages' in hers
          expect({
            fails: page.player().failure !== undefined,
            first: page.file() === LIARS[0],
          }).toEqual({ fails: only, first: !only })
        },
      )
    })

    it('stays in the last one when that has her next language too', async () => {
      files = files.slice(0, 2)
      const page = await open(prefersGerman('tt9000831', hers))
      await voices(page, 'ru', 'en')
      expect(page.file()).toBe(GERMAN)
      expect((await voices(page, 'fr', 'en')).leaves).toBeUndefined()
      expect(page.file()).toBe(GERMAN)
    })

    it('leaves three for their voices, and then goes back', async () => {
      lie()
      const page = await open(prefersGerman('tt9000824', hers))
      await voices(page, 'ru', 'fr')
      await voices(page, 'ru', 'en')
      await voices(page, 'ru', 'fr')
      expect(page.file()).toBe(LIARS[3])
      asked = []
      await voices(page, 'ru', 'fr')
      expect(page.file()).toBe(LIARS[1])
      // Nothing else is prepared beside it.
      expect(asked.map((body) => body.expectedFile)).toEqual([LIARS[1]])
    })
  })

  describe('in a later play with no kept link', () => {
    /** A first play that reads the voices of each file, in turn. */
    const playedOnce = async (page: FilmPlayerProps, ...read: string[][]) => {
      const first = await open(page)
      for (const languages of read) await voices(first, ...languages)
      await first.leave()
      localStorage.removeItem('finder:links')
    }
    const RUSSIAN_AND_FRENCH = ['ru', 'fr']
    const RUSSIAN_AND_ENGLISH = ['ru', 'en']

    it.each(['a film', 'an episode'])(
      'starts %s in the file with her next language, and not in the first',
      async (what) => {
        lie()
        files = files.slice(0, 3)
        const title = prefersGerman('tt9000841')
        const page =
          what === 'a film'
            ? title
            : {
                ...title,
                episode: {
                  season: 1,
                  episode: 2,
                  episodeId: title.film,
                  code: 'S1E2',
                },
              }
        await playedOnce(
          page,
          RUSSIAN_AND_FRENCH,
          RUSSIAN_AND_ENGLISH,
          RUSSIAN_AND_FRENCH,
        )
        const again = await open(page)
        expect(again.file()).toBe(LIARS[1])
        const { voice, leaves } = await voices(again, 'ru', 'en')
        expect(leaves).toBeUndefined()
        expect(voice?.language).toBe('en')
      },
    )

    it('goes to the next one that has it when that breaks, and then to any', async () => {
      lie()
      files = files.slice(0, 3)
      const page = prefersGerman('tt9000843')
      await playedOnce(
        page,
        RUSSIAN_AND_FRENCH,
        RUSSIAN_AND_ENGLISH,
        RUSSIAN_AND_ENGLISH,
      )
      const again = await open(page)
      expect(again.file()).toBe(LIARS[1])
      await act(() => again.player().play(2, true))
      expect(again.file()).toBe(LIARS[2])
      await act(() => again.player().play(3, true))
      expect(again.file()).toBe(LIARS[0])
      expect(again.player().failure).toBeUndefined()
    })

    it('starts in what there is when none has it', async () => {
      lie()
      files = files.slice(0, 2)
      const page = prefersGerman('tt9000844')
      await playedOnce(page, RUSSIAN_AND_FRENCH, RUSSIAN_AND_FRENCH)
      const again = await open(page)
      expect(again.file()).toBe(LIARS[0])
      expect((await voices(again, 'ru', 'fr')).leaves).toBeUndefined()
      expect(again.player().failure).toBeUndefined()
    })

    it('leaves a dub that says so for it', async () => {
      const dub = { id: ENGLISH, audio: ['ru'] }
      lie()
      files = [...files.slice(0, 2), dub]
      const page = prefersGerman('tt9000845')
      await playedOnce(page, RUSSIAN_AND_FRENCH, RUSSIAN_AND_ENGLISH)
      const again = await open(page)
      expect(again.file()).toBe(dub.id)
      expect((await voices(again, 'ru')).leaves).toBe(true)
      expect(again.file()).toBe(LIARS[1])
    })
  })

  it('leaves three for their voices, and plays the fourth when none has hers', async () => {
    lie()
    const page = await open(prefersGerman('tt9000825'))
    for (const _ of [1, 2, 3])
      expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
    expect((await voices(page, 'ru', 'fr')).leaves).toBeUndefined()
    expect(page.file()).toBe(LIARS[3])
    expect(page.player().failure).toBeUndefined()
  })

  it('leaves a dub that says so for a file it left with her next language', async () => {
    files = [
      { id: LIARS[0]!, audio: ['de'] },
      { id: LIARS[1]!, audio: ['de'] },
      { id: LIARS[2]!, audio: ['ru'] },
      { id: LIARS[3]!, audio: ['ru'] },
    ]
    const page = await open(prefersGerman('tt9000842'))
    await voices(page, 'ru', 'en')
    await act(() => page.player().play(2, true))
    // The last in German broke: a dub comes first in the server's order.
    expect(page.file()).toBe(LIARS[2])
    expect((await voices(page, 'ru')).leaves).toBe(true)
    expect(page.file()).toBe(LIARS[0])
  })

  it('stays in a dub that says so when it left none with her next language', async () => {
    files = [
      { id: LIARS[0]!, audio: ['de'] },
      { id: LIARS[1]!, audio: ['ru'] },
      { id: LIARS[2]!, audio: ['ru'] },
    ]
    const page = await open(prefersGerman('tt9000843'))
    await act(() => page.player().play(1, true))
    expect(page.file()).toBe(LIARS[1])
    expect((await voices(page, 'ru')).leaves).toBeUndefined()
    expect(page.file()).toBe(LIARS[1])
  })

  it('stays in a dub while an addon has still to answer, and leaves for the original once that lists it', async () => {
    lie()
    const inGerman = files.splice(4)
    for (const file of files) file.audio = ['ru']
    more = true
    const page = await open(prefersGerman('tt9000845'))
    expect((await voices(page, 'ru')).leaves).toBeUndefined()
    files.push(...inGerman)
    // The first of the next ones was prepared from the old list.
    await act(() => page.player().play(1, true))
    expect(page.file()).toBe(LIARS[1])
    expect((await voices(page, 'ru')).leaves).toBeUndefined()
    await act(() => page.player().play(2, true))
    expect(page.file()).toBe(LIARS[4])
    expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
    expect(page.file()).toBe(LIARS[5])
  })

  it('asks once for the one to go back to, and then plays what there is', async () => {
    files = [
      { id: LIARS[0]!, audio: ['de'] },
      { id: LIARS[1]!, audio: [] },
      { id: LIARS[2]!, audio: [] },
    ]
    const page = await open(prefersGerman('tt9000846'))
    expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
    expect((await voices(page, 'ru', 'en')).leaves).toBe(true)
    expect(page.file()).toBe(LIARS[2])
    gone = [LIARS[1]!, LIARS[2]!]
    await act(() => page.player().play(3, true))
    expect(page.file()).toBe(LIARS[0])
  })

  it('does not count the files that broke', async () => {
    lie()
    const page = await open(prefersGerman('tt9000826'))
    for (const at of [1, 2, 3]) await act(() => page.player().play(at, true))
    expect(page.file()).toBe(LIARS[3])
    expect((await voices(page, 'ru', 'en')).leaves).toBe(true)
    expect(page.file()).toBe(LIARS[4])
  })

  it('counts again in her own next play', async () => {
    lie()
    const page = await open(prefersGerman('tt9000827'))
    for (const _ of [1, 2, 3]) await voices(page, 'ru', 'fr')
    await act(() => page.player().play(0))
    expect(page.file()).toBe(LIARS[3])
    expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
  })

  it('looks for the original again in her own next play', async () => {
    lie()
    const page = await open(prefersGerman('tt9000832'))
    await voices(page, 'ru', 'en')
    for (const _ of [1, 2, 3]) await voices(page, 'ru', 'fr')
    expect(page.file()).toBe(LIARS[0])
    await act(() => page.player().play(0))
    expect(page.file()).toBe(LIARS[4])
    expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
  })

  it('stays in one that came back, though an addon has still to answer', async () => {
    files = [files[0]!]
    more = true
    const page = await open(prefersGerman('tt9000828'))
    expect((await voices(page, 'ru', 'fr')).leaves).toBe(true)
    expect(page.file()).toBe(MISLABELED)
    expect((await voices(page, 'ru', 'fr')).leaves).toBeUndefined()
    expect(page.player().failure).toBeUndefined()
  })

  it('stays in the one she picked by hand', async () => {
    const page = await open(props('tt9000829'))
    expect(page.file()).toBe(MISLABELED)
    await page.show()
    await act(async () => void page.player().chooseSource(2))
    await act(async () =>
      page.player().replacement!.check(document.createElement('video')),
    )
    expect(page.file()).toBe(GERMAN)
    expect((await voices(page, 'ru', 'en')).leaves).toBeUndefined()
    expect(page.file()).toBe(GERMAN)
  })
})

describe('an original that nobody knows (#6130)', () => {
  const start = async (film: string, guessed: string[], ...tags: string[]) => {
    guess = guessed
    const page = await open(german({ film }, 'original'))
    const { voice } = await voices(page, ...tags)
    return voice?.language
  }

  it("starts in the voice of the title's country", async () => {
    expect(await start('tt9000811', ['de'], 'ru', 'de')).toBe('de')
  })

  it('of the languages of one country, starts in the one of the main voice', async () => {
    expect(await start('tt9000813', ['en', 'hi'], 'hin', 'eng')).toBe('hin')
    // A dub is the default: the first that the country speaks.
    expect(await start('tt9000814', ['en', 'hi'], 'ru', 'hi', 'en')).toBe('en')
  })

  it("starts in the file's main voice when nothing says more, and reports it", async () => {
    const send = vi.fn<(failure: object) => void>()
    const stop = receiveFailures({ leaves: async () => false, send })
    expect(await start('tt9000812', [], 'ru', 'de')).toBe('ru')
    stop()
    expect(send.mock.calls.map(([failure]) => failure)).toEqual([
      expect.objectContaining({
        code: 'original_unknown',
        steps: expect.arrayContaining([
          expect.objectContaining({
            step: 'track',
            reason: 'original_unknown',
            origin: 'nothing',
          }),
        ]),
      }),
    ])
  })
})
