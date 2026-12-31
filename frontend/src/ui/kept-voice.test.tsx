// @vitest-environment happy-dom
// The voice the next play starts from (#6130): the one she picked by hand, and
// never one that the player chose.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })

const ID = 'a'.repeat(64)
/** What the server says the title was made in; none when nobody knows. */
let original: string[] | undefined
/** What it says each file has. */
let said: string[] | undefined

beforeEach(() => {
  localStorage.clear()
  original = ['de']
  said = undefined
  vi.stubGlobal('fetch', async (url: string) =>
    url.endsWith('resolver')
      ? Response.json({
          url: 'https://link.example/a',
          fileId: ID,
          next: 1,
          sources: [1],
          sourceDetails: [
            { next: 1, fileId: ID, audio: said },
            { next: 2, fileId: 'b'.repeat(64), audio: said },
          ],
          originalAudio: original,
        })
      : Response.json({ position: 0, revisions: [1] }),
  )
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
  const video = document.createElement('video')
  const list = said.map(voice)
  const audioTracks = Object.assign(new EventTarget(), list, {
    length: list.length,
  })
  Object.defineProperties(video, {
    readyState: { value: 4 },
    duration: { value: 6000 },
    audioTracks: { value: audioTracks },
  })
  let detach: (() => void) | undefined
  const metadata = () =>
    act(async () => void video.dispatchEvent(new Event('loadedmetadata')))
  await act(async () => {
    detach = result.current.attach(video)
    result.current.loaded(video)
    result.current.recovered()
  })
  await metadata()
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
