// @vitest-environment happy-dom
// The voice a playlist starts in (#6130): Video.js lists the voices in its
// adapter and not on the `<video>`, so nobody chose one and the playlist's own
// default played, which may be a dub.
import { PlaylistVoices } from '@filmes/finder/playlist-voices'
import { expect, test, vi } from 'vite-plus/test'
import { startInVoice as startsOn } from './playlist-voice'

type Track = { id: string; kind: string; language: string; enabled: boolean }
type Media = Parameters<typeof startsOn>[1]
type Choose = Parameters<typeof startsOn>[3]
const startInVoice = (media: Media, voices: PlaylistVoices, choose: Choose) =>
  startsOn(document.createElement('video'), media, voices, choose)

class List extends EventTarget {
  readonly tracks: Track[]
  constructor(...languages: string[]) {
    super()
    this.tracks = languages.map((language, at) => ({
      id: String(at),
      kind: at ? 'alternative' : 'main',
      language,
      enabled: !at,
    }))
  }
  get length() {
    return this.tracks.length
  }
  [Symbol.iterator]() {
    return this.tracks.values()
  }
}

/** The adapter as `HlsJsAdapter` is, whose engine comes with `opens`. */
function adapter() {
  const listeners = new Set<(name: string, data: object) => void>()
  const engine = {
    detachMedia: vi.fn<() => void>(),
    stopLoad: vi.fn<() => void>(),
    on: (_: string, hear: (name: string, data: object) => void) =>
      listeners.add(hear),
    off: (_: string, hear: (name: string, data: object) => void) =>
      listeners.delete(hear),
  }
  const media = Object.assign(new EventTarget(), {
    engine: undefined as typeof engine | undefined,
    audioTracks: undefined as List | undefined,
  })
  return {
    media: media as unknown as Media,
    engine,
    listeners,
    opens: (list: List) => {
      Object.assign(media, { engine, audioTracks: list })
      media.dispatchEvent(new Event('loadstart'))
    },
    parsed: (...audioTracks: object[]) =>
      listeners.forEach((hear) => hear('hlsManifestParsed', { audioTracks })),
  }
}

const languages = (video: HTMLVideoElement) =>
  Array.from(
    (video as unknown as { audioTracks: Iterable<Track> }).audioTracks,
    ({ language }) => language,
  )

test('the element lists what the adapter reads, each time it opens', () => {
  const video = document.createElement('video')
  const voices = new PlaylistVoices()
  const off = voices.on(video)
  const { media, opens } = adapter()
  const stop = startInVoice(media, voices, () => ({}))
  expect(voices.unlisted).toBe(true)
  const heard = vi.fn<() => void>()
  voices.addEventListener('addtrack', heard)

  const first = new List('ru', 'en')
  opens(first)
  first.dispatchEvent(new Event('addtrack'))
  expect(languages(video)).toEqual(['ru', 'en'])
  const second = new List('fr')
  opens(second)
  first.dispatchEvent(new Event('addtrack'))
  second.dispatchEvent(new Event('addtrack'))
  expect(languages(video)).toEqual(['fr'])
  expect(voices.unlisted).toBe(false)
  expect(heard).toHaveBeenCalledTimes(2)

  stop()
  off()
  expect('audioTracks' in video).toBe(false)
})

test("a playlist without voices leaves the browser's own list", () => {
  const video = document.createElement('video')
  const own = new List('de')
  Object.defineProperty(video, 'audioTracks', {
    value: own,
    configurable: true,
  })
  const voices = new PlaylistVoices()
  voices.on(video)
  voices.follow(new List())
  const heard = vi.fn<() => void>()
  voices.addEventListener('change', heard)
  own.dispatchEvent(new Event('change'))
  expect(languages(video)).toEqual(['de'])
  expect(heard).toHaveBeenCalledOnce()
})

test('the playlist starts in the voice the player chooses, and not in its default', () => {
  const { media, opens, parsed, listeners } = adapter()
  const choose = vi.fn<Choose>((tracks) => ({ voice: tracks[1] }))
  const stop = startInVoice(media, new PlaylistVoices(), choose)
  opens(new List())
  const tracks = [
    { name: 'Русский', lang: 'ru', default: true },
    { name: 'English', lang: 'en', default: false },
  ]
  parsed(...tracks)
  expect(choose).toHaveBeenCalledExactlyOnceWith([
    { kind: 'main', language: 'ru', label: 'Русский' },
    { kind: 'alternative', language: 'en', label: 'English' },
  ])
  expect(tracks.map((track) => track.default)).toEqual([false, true])
  stop()
  expect(listeners.size).toBe(0)
})

test.each([
  ['two voices that say the same', ['a', 'a', 'a'], [false, false, true]],
  ['the same voice in another group', ['a', 'a', 'b'], [false, true, true]],
])('tells apart %s', (_, groups, defaults) => {
  const { media, opens, parsed } = adapter()
  const at = groups[2] === 'a' ? 2 : 1
  startInVoice(media, new PlaylistVoices(), (tracks) => ({ voice: tracks[at] }))
  opens(new List())
  const tracks = ['ru', 'en', 'en'].map((lang, index) => ({
    groupId: groups[index],
    name: lang,
    lang,
    default: !index,
  }))
  parsed(...tracks)
  expect(tracks.map((track) => track.default)).toEqual(defaults)
})

test('with none of hers the playlist keeps its default, or asks for nothing when another file comes', async () => {
  const { media, engine, opens, parsed } = adapter()
  const choose = vi.fn<Choose>(() => ({}))
  startInVoice(media, new PlaylistVoices(), choose)
  opens(new List())
  const kept = { name: '1', default: true }
  parsed(kept)
  expect(kept.default).toBe(true)
  expect(engine.detachMedia).not.toHaveBeenCalled()
  choose.mockReturnValue({ leaves: true })
  parsed({ name: '1', lang: 'ru' })
  await Promise.resolve()
  expect(engine.detachMedia).toHaveBeenCalledOnce()
  expect(engine.stopLoad).toHaveBeenCalledOnce()
})
