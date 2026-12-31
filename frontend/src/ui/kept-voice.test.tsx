// @vitest-environment happy-dom
// The voice the next play starts from (#6130): the one she picked by hand, and
// never one that the player chose.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })

const ID = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
/** What the server says the title was made in; none when nobody knows. */
let original: string[] | undefined
/** What it says each file has. */
let said: string[] | undefined
/** The language of the second file: what a pick of it finds. */
let other: string

beforeEach(() => {
  localStorage.clear()
  original = ['de']
  said = undefined
  other = 'en'
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const { from, requestedAudio } = JSON.parse(init!.body as string) as {
      from?: number
      requestedAudio?: string
    }
    if (requestedAudio && requestedAudio !== other)
      return Response.json({ error: 'no_source' }, { status: 404 })
    const next = from ? 2 : 1
    return Response.json({
      url: 'https://link.example/' + next,
      fileId: from ? OTHER : ID,
      next,
      sources: [1, 2],
      sourceDetails: [
        { next: 1, fileId: ID, audio: said },
        { next: 2, fileId: OTHER, audio: [other] },
      ],
      originalAudio: original,
    })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type Voice = { language: string; label: string; kind: string; enabled: boolean }
/** `ru`, or `en Commentary`: the first one is the file's default. */
const voice = (said: string, at: number): Voice => {
  const [language = '', ...label] = said.split(' ')
  const kind = at ? 'alternative' : 'main'
  return { language, label: label.join(' '), kind, enabled: !at }
}

const asksOriginal = (more: Partial<FilmPlayerProps['profile']> = {}) => ({
  ...film,
  profile: {
    ...film.profile,
    preferredAudioLanguage: 'original',
    fallbackAudioLanguage: 'en',
    ...more,
  },
})

/** A page that plays a file with these voices, listed by the browser. */
async function plays(said: string[], props: FilmPlayerProps = asksOriginal()) {
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  let list: Voice[]
  let audioTracks: EventTarget & { length: number }
  let video: HTMLVideoElement
  let detach: (() => void) | undefined
  /** The browser lists these from now on, in objects of its own. */
  const lists = (voices: string[]) => {
    list = voices.map(voice)
    Object.assign(audioTracks, list, { length: list.length })
  }
  const metadata = () =>
    act(async () => void video.dispatchEvent(new Event('loadedmetadata')))
  /** The file that came shows, with these voices. */
  const shows = async (voices: string[]) => {
    await act(async () => detach?.())
    video = document.createElement('video')
    audioTracks = Object.assign(new EventTarget(), { length: 0 })
    lists(voices)
    Object.defineProperties(video, {
      readyState: { value: 4 },
      duration: { value: 6000 },
      audioTracks: { value: audioTracks },
    })
    await act(async () => {
      detach = result.current.attach(video)
      result.current.loaded(video)
      result.current.recovered()
    })
    await metadata()
  }
  await shows(said)
  const on = () => {
    const { language, label } = list.find((track) => track.enabled)!
    return [language, label].filter(Boolean).join(' ')
  }
  const turnTo = (said: string) =>
    act(async () => {
      for (const [at, track] of list.entries())
        track.enabled =
          said === [track.language, track.label].join(' ').trim() && at >= 0
      audioTracks.dispatchEvent(new Event('change'))
    })
  return {
    on,
    metadata,
    /** Picks one in the browser's own list, which tells nobody else. */
    turnTo,
    shows,
    /** The player lists its voices anew, and another one is on. */
    async relists(voices: string[]) {
      lists(voices)
      await act(async () => void audioTracks.dispatchEvent(new Event('change')))
    },
    file: () => result.current.source?.fileId,
    /** Picks the other file, or a voice that is looked for in it. The film goes
     * on until that file, tried beside it, opens. */
    async asks(language?: string) {
      await act(async () => void result.current.chooseSource(2, language))
      const tried = document.createElement('video')
      Object.defineProperty(tried, 'readyState', { value: 4 })
      await act(async () => result.current.replacement?.check(tried))
    },
    /** Picks a voice that the page plays by itself. */
    reads: (language: string) =>
      act(async () => result.current.audioChosen(language)),
    /** Picks it in Voz. */
    async picks(said: string) {
      await turnTo(said)
      await act(async () => result.current.audioChosen(said.split(' ')[0]))
    },
    leave: () =>
      act(async () => {
        detach?.()
        unmount()
      }),
  }
}

it('a voice that passed for an unknown original gives way to the original', async () => {
  original = undefined
  const first = await plays(['ru', 'de'])
  expect(first.on()).toBe('ru')
  await first.leave()
  original = ['de']
  expect((await plays(['ru', 'de'])).on()).toBe('de')
})

it('a dub that played for want of the original is not asked for again', async () => {
  const first = await plays(['ru', 'en'])
  expect(first.on()).toBe('en')
  await first.leave()
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('de')
})

it('nor one that an older page kept', async () => {
  const first = await plays(['ru', 'en'])
  await first.leave()
  const key = Object.keys(localStorage).find((k) =>
    k.startsWith('finder:last'),
  )!
  const kept = JSON.parse(localStorage.getItem(key)!) as object
  localStorage.setItem(key, JSON.stringify({ ...kept, audio: 'en' }))
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('de')
})

it.each(['picks', 'turnTo'] as const)(
  'a voice she %s is the next one too, and the one after it',
  async (way) => {
    const first = await plays(['ru', 'en', 'de'])
    await first[way]('en')
    await first.leave()
    const next = await plays(['ru', 'en', 'de'])
    expect(next.on()).toBe('en')
    await next.leave()
    expect((await plays(['ru', 'en', 'de'])).on()).toBe('en')
  },
)

it('the dub that was already on is hers once she picks it', async () => {
  const first = await plays(['ru', 'en'])
  await first.picks('en')
  await first.leave()
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('en')
})

it('the dub she came back to is hers, though it played by itself before', async () => {
  const first = await plays(['ru', 'en'])
  await first.picks('ru')
  await first.metadata()
  await first.picks('en')
  await first.metadata()
  await first.leave()
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('en')
})

it('of two voices of a language, the one she picked stays when the file loads again', async () => {
  const page = await plays(['de Stereo', 'de Surround'])
  expect(page.on()).toBe('de Stereo')
  await page.picks('de Surround')
  await page.metadata()
  expect(page.on()).toBe('de Surround')
})

it.each([
  [['ru', 'de Kommentar', 'de Deutsch'], 'de Deutsch'],
  // Only a commentary is in the original: her next language.
  [['ru', "de Director's commentary", 'en'], 'en'],
])('of %j the dialogue starts: %s', async (voices, starts) => {
  expect((await plays(voices)).on()).toBe(starts)
})

it.each([
  ['picked by hand is not left', 'ru', undefined],
  ['that played by itself is left', undefined, true],
])('a dub %s for a file with the original', async (_, picked, leaves) => {
  said = ['de']
  other = 'de'
  const first = await plays(['ru', 'en'])
  if (picked) await first.picks(picked)
  await first.leave()
  const { result } = renderHook(() => usePlayer(asksOriginal(), () => {}))
  await act(() => result.current.play(0))
  let detach: (() => void) | undefined
  await act(async () => {
    detach = result.current.attach(document.createElement('video'))
  })
  // What hls.js asks before the first segment.
  const next = await act(async () =>
    result.current.playlistVoice(ID, ['ru', 'en'].map(voice)),
  )
  expect(next.leaves).toBe(leaves)
  expect(next.voice?.language).toBe(picked)
  await act(async () => detach?.())
})

it('voices that the player lists anew are no pick of hers', async () => {
  const first = await plays(['ru', 'en', 'de'])
  await first.relists(['en', 'ru', 'de'])
  await first.leave()
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('de')
})

it('the very voice she picked is of its file alone', async () => {
  const page = await plays(['de Stereo', 'de Surround'])
  await page.picks('de Surround')
  await page.asks()
  expect(page.file()).toBe(OTHER)
  await page.shows(['de Stereo', 'de Surround'])
  expect(page.on()).toBe('de Stereo')
})

it('a voice she found in another file is the next one too', async () => {
  const first = await plays(['ru', 'de'])
  await first.asks('en')
  expect(first.file()).toBe(OTHER)
  await first.shows(['ru', 'en'])
  expect(first.on()).toBe('en')
  await first.leave()
  expect((await plays(['ru', 'en', 'de'])).on()).toBe('en')
})

it('in the file that brought her voice she may pick another, which stays', async () => {
  const page = await plays(['ru', 'de'])
  await page.asks('en')
  await page.shows(['ru', 'en'])
  await page.picks('ru')
  await page.shows(['ru', 'en'])
  expect(page.on()).toBe('ru')
})

it('a voice that no file has leaves her last pick as it was', async () => {
  const first = await plays(['ru', 'en', 'de'])
  await first.picks('en')
  await first.asks('ja')
  expect(first.file()).toBe(ID)
  await first.leave()
  expect((await plays(['ru', 'en', 'ja', 'de'])).on()).toBe('en')
})

it('a voice that the file promised and does not have is not kept', async () => {
  other = 'ja'
  const first = await plays(['ru', 'de'])
  await first.asks('ja')
  await first.shows(['ru'])
  await first.leave()
  expect((await plays(['ru', 'ja', 'de'])).on()).toBe('de')
})

it('a voice the page plays by itself is kept, whatever the label of the file', async () => {
  said = ['en']
  const first = await plays([])
  await first.reads('ru')
  await first.leave()
  expect((await plays(['en', 'ru', 'de'])).on()).toBe('ru')
})
