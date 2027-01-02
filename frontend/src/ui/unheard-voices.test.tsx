// @vitest-environment happy-dom
// A voice that nothing on this computer can play (#6109): the Motor marks it in
// its list, and answers 415 for a segment that needs it. hls.js is the real one.
import { playlistReading, readBy } from '@filmes/finder/media-reading'
import {
  NO_DECODER,
  setUnheard,
  unheardOn,
  type ListedVoice,
} from '@filmes/finder/unheard-voices'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { guardPlaylist, type SegmentOwner } from './episode-loader'
import { film } from './film-props.fixture'
import { filmingVideo } from './filming-video.fixture'
import { listOf, readsList } from './motor-list.fixture'

beforeEach(() => {
  localStorage.clear()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ALONE = [
  '#EXTM3U',
  '#EXT-X-VERSION:4',
  `#EXT-X-SESSION-DATA:DATA-ID="${NO_DECODER}",VALUE="YES"`,
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640029,mp4a.40.2"',
  'playlist.m3u8',
].join('\n')

type Choose = NonNullable<
  NonNullable<Parameters<typeof readsList>[1]>['choose']
>
const opens = (master: string, choose?: Choose) => readsList(master, { choose })
const second: Choose = (voices) => ({ voice: voices[1] })

it('a list with no mark starts in the voice the player says too, and is never left', async () => {
  const chosen = await opens(listOf('pt*', 'ja'), second)
  expect(chosen.voice).toBe(1)
  expect(chosen.asked.filter((name) => /^(audio0|a0seg)/.test(name))).toEqual(
    [],
  )
  const { asked, broke, video } = await opens(listOf('pt*', 'ja'))
  expect(asked).toContain('audio0.m3u8')
  expect(broke).not.toHaveBeenCalled()
  expect([...unheardOn(video)]).toEqual([])
})

it('starts in the voice the player says, and never asks for the marked default', async () => {
  const { asked, voice, broke, video } = await opens(
    listOf('ja*!', 'pt'),
    second,
  )
  expect(voice).toBe(1)
  expect(asked).toContain('audio1.m3u8')
  expect(asked.filter((name) => /^(audio0|a0seg)/.test(name))).toEqual([])
  expect(broke).not.toHaveBeenCalled()
  expect([...unheardOn(video)]).toEqual(['0'])
})

it.each([
  ['the voice to start in', listOf('pt', 'ja*!')],
  ['the only voice', ALONE],
])('leaves before it asks for anything (%s)', async (_, master) => {
  const { asked, broke, chooses } = await opens(master, () => ({
    leaves: true,
    fails: true,
  }))
  // hls.js may ask for the lists of its segments first, which cost nothing.
  expect(asked.filter((name) => name.endsWith('.ts'))).toEqual([])
  expect(broke).toHaveBeenCalledOnce()
  expect(chooses).toHaveBeenCalledOnce()
  expect(chooses.mock.calls[0]![0].at(-1)).toMatchObject({ unheard: true })
})

type Heard = { fragment?: string; code?: number }
/** A film at 12 s whose voice `now` was turned to after `before` sounded. */
function turnsTo(
  now: number,
  before?: number,
  came = 'audio',
  element?: HTMLVideoElement,
) {
  const video = element ?? document.createElement('video')
  if (!element)
    Object.defineProperties(video, {
      readyState: { get: () => 4 },
      currentTime: { value: 12 },
    })
  const heard = new Map<string, (name: string, data: object) => void>()
  let answer: { onSuccess: () => void } | undefined
  const engine = {
    config: {
      loader: class {
        load(_: object, __: object, callbacks: typeof answer) {
          answer = callbacks
        }
        abort() {}
        destroy() {}
      },
      fragLoadPolicy: { default: {} },
    },
    media: video,
    audioTrack: before ?? now,
    on: (name: string, listener: (name: string, data: object) => void) =>
      heard.set(name, listener),
    off: () => {},
    startLoad: vi.fn<(at: number) => void>(),
    stopLoad: () => {},
  }
  readBy(
    video,
    playlistReading(video, () => ({ engine }) as never),
  )
  const lost = vi.fn<SegmentOwner['lost']>()
  guardPlaylist(Object.assign(new EventTarget(), { engine }) as never, {
    only: () => true,
    hadItsTime: () => false,
    again: () => {},
    lost,
    startsAt: () => 0,
  })
  const ask = (type: string, sn: number | 'initSegment') => {
    const frag = { type, sn }
    new engine.config.loader().load(
      { frag },
      { loadPolicy: {} },
      { onSuccess: () => {} },
    )
    return frag
  }
  const comes = (type: string, sn: number | 'initSegment') => {
    ask(type, sn)
    answer!.onSuccess()
  }
  if (before !== undefined) {
    comes(came, 0)
    engine.audioTrack = now
    if (now !== before) comes('audio', 'initSegment')
  }
  return {
    video,
    engine,
    lost,
    sounds: () => comes('audio', 1),
    restart: () => heard.get('hlsManifestParsed')!('hlsManifestParsed', {}),
    ask,
    refuses: (
      { fragment = 'audio', code = 415 }: Heard = {},
      frag = ask(fragment, 2),
    ) =>
      heard.get('hlsError')!('hlsError', {
        fatal: true,
        details: 'fragLoadError',
        frag,
        response: { code },
      }),
  }
}

it('a voice that turns out not to play gives way to the one before', () => {
  const { engine, video, lost, refuses } = turnsTo(1, 0)
  setUnheard(video, ['2'])
  refuses()
  expect(engine.audioTrack).toBe(0)
  expect(engine.startLoad).toHaveBeenCalledWith(12)
  expect([...unheardOn(video)]).toEqual(['2', '1'])
  expect(lost).not.toHaveBeenCalled()
})

it('a late refusal of B leaves C playing after A', () => {
  const { engine, video, ask, refuses, lost } = turnsTo(1, 0)
  const second = ask('audio', 2)
  engine.audioTrack = 2
  const third = ask('audio', 3)
  refuses({}, second)
  expect(engine.audioTrack).toBe(2)
  expect([...unheardOn(video)]).toEqual([])
  expect(lost).not.toHaveBeenCalled()
  expect(engine.startLoad).not.toHaveBeenCalled()
  refuses({}, third)
  expect(engine.audioTrack).toBe(0)
  expect([...unheardOn(video)]).toEqual(['2'])
})

it('a previous playlist cannot refuse the same track in a new session', () => {
  const { engine, video, ask, refuses, restart, lost } = turnsTo(1, 0)
  const old = ask('audio', 2)
  restart()
  refuses({}, old)
  expect(lost).not.toHaveBeenCalled()
  expect(engine.audioTrack).toBe(1)
  expect([...unheardOn(video)]).toEqual([])
  refuses()
  expect(lost.mock.calls[0]?.[0]).toBe('no_decoder')
})

it('a session that is gone is still told as such', () => {
  const { engine, lost, refuses } = turnsTo(1, 0)
  refuses({ code: 404 })
  expect(engine.audioTrack).toBe(1)
  expect(lost.mock.calls[0]?.[0]).toBe('session_gone')
})

it.each([
  ['the first voice, refused with no mark', () => turnsTo(0), 'audio'],
  ['the voice that sounded until now', () => turnsTo(0, 0), 'audio'],
  [
    'one of a file whose picture came alone',
    () => turnsTo(1, 0, 'main'),
    'audio',
  ],
  ['a voice that comes with the picture', () => turnsTo(1, 0), 'main'],
])('%s leaves the file, with no other to go back to', (_, turns, fragment) => {
  const { engine, lost, refuses } = turns()
  const on = engine.audioTrack
  refuses({ fragment })
  expect(lost.mock.calls[0]?.[0]).toBe('no_decoder')
  expect(engine.audioTrack).toBe(on)
  expect(engine.startLoad).not.toHaveBeenCalled()
})

const voice = (
  language: string,
  unheard = false,
  main = false,
  label = '',
): ListedVoice => ({
  language,
  label,
  kind: main ? 'main' : 'alternative',
  ...(unheard && { unheard }),
})
/** The voices an element lists; the first is the one that is on. */
class Voices extends EventTarget {
  length: number;
  [at: number]: Track
  constructor(...languages: string[]) {
    super()
    this.length = languages.length
    for (const [at, language] of languages.entries())
      this[at] = {
        id: String(at),
        kind: at ? 'alternative' : 'main',
        language,
        label: '',
        enabled: !at,
      }
  }
  get on() {
    return Array.from(this).findIndex(({ enabled }) => enabled)
  }
  turns(to: number) {
    for (const [at, track] of Array.from(this).entries())
      track.enabled = at === to
    this.dispatchEvent(new Event('change'))
  }
}
type Track = Required<Omit<ListedVoice, 'unheard'>> & {
  id: string
  kind: string
  enabled: boolean
}
type Asked = {
  from?: number
  failedFiles?: string[]
  requestedAudio?: string
  list?: boolean
}
/** What a page knows of a title's files goes on to its next test. */
let titles = 0
const url = (n: number) => `http://127.0.0.1:11471/hlsv2/${n}/master.m3u8`

/** A title made in Japanese, of these files, the first through the Motor. */
async function title(
  files: string[][],
  {
    profile = {},
    manual = false,
    listed,
    marked = [],
    anime,
  }: {
    profile?: Partial<FilmPlayerProps['profile']>
    manual?: boolean
    /** The voices the element lists of the first file, and those marked. */
    listed?: Voices
    marked?: string[]
    anime?: FilmPlayerProps
  } = {},
) {
  const id = `tt90061${++titles}`
  const asked: Asked[] = []
  const saved: unknown[] = []
  const sourceDetails = files.map((audio, n) => ({
    next: n + 1,
    fileId: String(n + 1).repeat(64),
    resolution: 1080,
    audio,
  }))
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    if (address.endsWith('audio-anime'))
      saved.push(JSON.parse(init?.body as string))
    if (!address.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init?.body as string) as Asked
    asked.push(body)
    const found = sourceDetails.find(
      ({ next, fileId, audio }) =>
        next > (body.from ?? 0) &&
        !body.failedFiles?.includes(fileId) &&
        (!body.requestedAudio || audio.includes(body.requestedAudio)),
    )
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...found,
      url: url(found.next),
      container: 'remux',
      originalAudio: ['ja'],
      sources: sourceDetails.map(({ next }) => next),
      sourceDetails,
      remaining: files.length - found.next,
    })
  })
  const { result } = renderHook(() =>
    usePlayer(
      anime ?? {
        ...film,
        film: id,
        profile: {
          ...film.profile,
          preferredAudioLanguage: 'original',
          fallbackAudioLanguage: 'pt-BR',
          audioLanguages: undefined,
          ...profile,
        },
      },
      () => {},
    ),
  )
  await act(() => result.current.play(0, false, 'error', manual))
  const { video } = filmingVideo()
  if (listed) Object.assign(video, { audioTracks: listed })
  setUnheard(video, marked)
  const opens = async (on: HTMLVideoElement) => {
    const detach = await act(async () => result.current.attach(on))
    await act(async () => void on.dispatchEvent(new Event('loadedmetadata')))
    return detach
  }
  const detach = await opens(video)
  return {
    player: result,
    saved,
    asked,
    video,
    /** The file breaks, and the next takes its place with these voices. */
    goesTo: async (voices: Voices) => {
      const { next } = result.current.source!
      await act(async () => void result.current.mediaFailed(video, next))
      await waitFor(() => expect(result.current.source?.next).toBe(next + 1))
      await act(async () => detach?.())
      await opens(Object.assign(filmingVideo().video, { audioTracks: voices }))
    },
    /** The list of the file on the screen, and the film leaves it if told so. */
    lists: async (...voices: ListedVoice[]) => {
      let first: number | undefined
      let answer: ReturnType<typeof result.current.playlistVoice> = {}
      await act(async () => {
        answer = result.current.playlistVoice(
          result.current.source!.fileId,
          voices,
        )
        first = voices.findIndex((each) => each === answer.voice)
      })
      if (answer.leaves) first = undefined
      if (answer.fails)
        await act(async () => void result.current.mediaFailed(video, 1))
      return first
    },
  }
}

it('the Motor starts in the original when both voices are defaults (#6014)', async () => {
  const { player } = await title([['ja', 'cs']])
  const { asked, voice } = await readsList(listOf('cs*', 'ja*'), {
    choose: (voices) =>
      player.current.playlistVoice(player.current.source!.fileId, voices),
    startsAt: () => 18.25,
  })
  expect(voice).toBe(1)
  expect(asked).toContain('audio1.m3u8')
  expect(asked).toContain('seg3.ts')
  expect(asked.filter((name) => /^(audio0|a0seg)/.test(name))).toEqual([])
})

it('another file with the original has its turn, and not the dub before it', async () => {
  const { player, asked, lists } = await title([
    ['ja', 'pt-BR'],
    ['pt-BR'],
    ['ja'],
  ])
  expect(await lists(voice('por'), voice('jpn', true, true))).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
  const search = asked.at(-1)
  expect(search?.failedFiles).toContain('1'.repeat(64))
  // By the title's own code, and not the one of the file.
  expect(search?.requestedAudio).toBe('ja')
  expect(player.current.failure).toBeUndefined()
})

it('an only voice with no language is taken for the one the file says', async () => {
  const { player, lists } = await title([['ja'], ['pt-BR'], ['ja']])
  expect(await lists(voice('', true, true))).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
})

it('with no other file that has it, says so and starts no dub', async () => {
  const { player, lists } = await title([['ja', 'pt-BR'], ['pt-BR']])
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toBe(
      'Este computador não consegue tocar a voz original deste arquivo, e nenhum outro arquivo com essa voz abriu.',
    ),
  )
  expect(player.current.source?.next).toBe(1)
})

it('the next original that does not play here either does not open the way to a dub', async () => {
  const { player, lists } = await title([
    ['ja', 'pt-BR'],
    ['ja', 'pt-BR'],
    ['pt-BR'],
  ])
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() => expect(player.current.source?.next).toBe(2))
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toContain('voz original'),
  )
})

it('a file she picked by hand is not left for another', async () => {
  const { player, asked, lists } = await title([['ja', 'pt-BR'], ['ja']], {
    manual: true,
  })
  const before = asked.length
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toBe(
      'Este computador não consegue tocar a voz deste arquivo. Escolha outra fonte.',
    ),
  )
  expect(asked).toHaveLength(before)
})

it.each([
  ['her dub plays, and the original is only marked', false, 0],
  ['her dub does not play, and no other file has it', true, 1],
])('for a profile that asks for a dub: %s', async (_, unheard, first) => {
  const { player, lists } = await title([['pt-BR', 'ja'], ['ja']], {
    profile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'original',
    },
  })
  expect(await lists(voice('por', unheard), voice('jpn', !unheard, true))).toBe(
    first,
  )
  expect(player.current.source?.next).toBe(1)
  expect(player.current.failure).toBeUndefined()
})

const DUBS = [voice('por', false, true), voice('eng')]
const MARKED = [voice('por'), voice('jpn', true, true)]

it('a file that says it has the original, and has only dubs, gives way too', async () => {
  const { player, lists } = await title([['ja'], ['ja'], ['ja']])
  await lists(...MARKED)
  await waitFor(() => expect(player.current.source?.next).toBe(2))
  expect(await lists(...DUBS)).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
  expect(await lists(voice('por', false, true), voice('jpn'))).toBe(1)
})

it('and with none left it says so, and goes back to no dub', async () => {
  const { player, lists } = await title([['ja'], ['ja'], ['ja']])
  // The first is left for its dubs, and one of them is her next language.
  await lists(...DUBS)
  await waitFor(() => expect(player.current.source?.next).toBe(2))
  await lists(...MARKED)
  await waitFor(() => expect(player.current.source?.next).toBe(3))
  await lists(...DUBS)
  await waitFor(() =>
    expect(player.current.failure?.message).toContain('voz original'),
  )
})

it('goes past three files with only dubs for the original that did not play', async () => {
  const { player, lists } = await title(Array.from({ length: 6 }, () => ['ja']))
  await lists(...MARKED)
  for (const next of [2, 3, 4, 5]) {
    await waitFor(() => expect(player.current.source?.next).toBe(next))
    await lists(...DUBS)
  }
  await waitFor(() => expect(player.current.source?.next).toBe(6))
  expect(await lists(voice('por', false, true), voice('jpn'))).toBe(1)
})

it('another voice in the original plays in its place, in the same file', async () => {
  const { player, lists } = await title([['ja'], ['ja']])
  expect(await lists(voice('jpn', true, true), voice('por'), voice('ja'))).toBe(
    2,
  )
  expect(player.current.source?.next).toBe(1)
})

it('a commentary in the original does not', async () => {
  const { player, lists } = await title([['ja'], ['ja']])
  expect(
    await lists(voice('jpn', true, true), voice('ja', false, false, 'Comment')),
  ).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(2))
})

it('without a playable default, the original still gives way to no dub', async () => {
  const { player, lists } = await title([['ja'], ['ja']])
  const others = [voice('fre', true, true), voice('ger')]
  expect(await lists(...others)).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(2))
  expect(await lists(...others)).toBeUndefined()
  await waitFor(() => expect(player.current.failure).toBeDefined())
  expect(player.current.source?.next).toBe(2)
})

function series() {
  return {
    ...film,
    details: { anime: true, title: 'Anime' },
    profile: { ...film.profile, animeAudio: 'subtitled' },
    episode: { season: 1, episode: 1, episodeId: 'tt1', code: 'S01E01' },
  }
}

it.each(['refused', 'cancelled', 'mismatched', 'advertised only', 'accepted'])(
  'an anime voice in another file is %s',
  async (outcome) => {
    const anime = series()
    const { player, saved } = await title([['ja'], ['fr']], { anime })
    await act(async () => void player.current.chooseSource(2, 'fr'))
    await waitFor(() => expect(player.current.replacement).toBeDefined())
    expect(saved).toEqual([])
    const next = Object.assign(filmingVideo().video, {
      audioTracks: new Voices('fre'),
    })
    if (outcome === 'cancelled')
      await act(async () => player.current.stopRecovery(false))
    else
      await act(async () =>
        player.current.replacement?.check(
          outcome === 'refused' ? undefined : next,
        ),
      )
    expect(saved).toEqual([])
    const changed = outcome !== 'refused' && outcome !== 'cancelled'
    await waitFor(() =>
      expect(player.current.source?.next).toBe(changed ? 2 : 1),
    )
    if (changed) {
      await act(async () => {
        if (outcome === 'mismatched')
          Object.assign(next, { audioTracks: new Voices('jpn') })
        if (outcome === 'advertised only')
          Object.assign(next, { audioTracks: new Voices() })
        player.current.attach(next)
        next.dispatchEvent(new Event('loadedmetadata'))
      })
      await act(async () => player.current.recovered())
      await act(async () => player.current.recovered())
    }
    expect(saved).toMatchObject(
      outcome === 'accepted' ? [{ language: 'fr' }] : [],
    )
    const later = renderHook(() =>
      usePlayer(
        {
          ...anime,
          episode: { ...anime.episode, episode: 2, episodeId: 'tt2' },
        },
        () => {},
      ),
    )
    expect(later.result.current.viewing.audio).toBe(
      outcome === 'accepted' ? 'fr' : 'original',
    )
  },
)

it('only a voice that sounds follows an anime to the next episode', async () => {
  const anime = series()
  const listed = new Voices('jpn', 'fre', 'eng')
  const { player, video, saved } = await title([['ja']], { listed, anime })
  const motor = turnsTo(2, 0, 'audio', video)
  await act(async () => {
    listed.turns(2)
    player.current.audioChosen('eng')
    motor.sounds()
  })
  expect(saved).toMatchObject([{ language: 'eng' }])
  await act(async () => {
    motor.engine.audioTrack = 1
    listed.turns(1)
    player.current.audioChosen('fre')
    motor.refuses()
    listed.turns(motor.engine.audioTrack)
  })
  expect(saved).toMatchObject([{ language: 'eng' }])
  const next = renderHook(() =>
    usePlayer(
      { ...anime, episode: { ...anime.episode, episode: 2, episodeId: 'tt2' } },
      () => {},
    ),
  )
  expect(next.result.current.viewing.audio).toBe('eng')
})

it('a voice she picked and the page took back is not her pick', async () => {
  const listed = new Voices('eng', 'fre')
  const { player, video, goesTo } = await title([['en'], ['en'], ['en']], {
    listed,
  })
  await act(async () => {
    listed.turns(1)
    player.current.audioChosen('fre')
  })
  setUnheard(video, ['1'])
  await act(async () => listed.turns(0))
  const next = new Voices('eng', 'fre', 'jpn')
  await goesTo(next)
  expect(next.on).toBe(2)
})

it('a rapid second pick that fails goes back to the last voice that sounded', async () => {
  const listed = new Voices('jpn', 'fre', 'ger')
  const { player, video, goesTo } = await title([['ja'], ['ja']], { listed })
  const motor = turnsTo(1, 0, 'audio', video)
  await act(async () => {
    listed.turns(1)
    player.current.audioChosen('fre')
    motor.engine.audioTrack = 2
    listed.turns(2)
    player.current.audioChosen('ger')
    motor.refuses()
    listed.turns(motor.engine.audioTrack)
  })
  expect(listed.on).toBe(0)
  const next = new Voices('fre', 'jpn', 'ger')
  await goesTo(next)
  expect(next.on).toBe(1)
})

it('the quality that plays, picked after it, asks for no file in that voice', async () => {
  const listed = new Voices('jpn', 'fre')
  const { player, asked, video } = await title([['ja'], ['fr']], { listed })
  await act(async () => {
    listed.turns(1)
    player.current.audioChosen('fre')
  })
  setUnheard(video, ['1'])
  await act(async () => listed.turns(0))
  await act(async () => void player.current.chooseQuality(1080))
  // Only the list is asked for: the film goes on in its file.
  expect(asked.at(-1)).toMatchObject({ list: true, resolution: 1080 })
})

it('and the one she had picked before it is hers again', async () => {
  const listed = new Voices('eng', 'fre', 'ger')
  const { player, video, goesTo } = await title([['en'], ['en'], ['en']], {
    listed,
  })
  for (const [at, language] of [
    [2, 'ger'],
    [1, 'fre'],
  ] as const)
    await act(async () => {
      listed.turns(at)
      player.current.audioChosen(language)
    })
  setUnheard(video, ['1'])
  await act(async () => listed.turns(2))
  const next = new Voices('eng', 'fre', 'jpn', 'ger')
  await goesTo(next)
  expect(next.on).toBe(3)
})

it('of two voices in the original, the element starts in the one that plays', async () => {
  const listed = new Voices('jpn', 'por', 'jpn')
  await title([['ja']], { listed, marked: ['0'] })
  expect(listed.on).toBe(2)
})

it('the very voice she picked, marked when the file opens again, gives way to the other', async () => {
  const listed = new Voices('jpn', 'jpn')
  const { lists } = await title([['ja'], ['ja']], { listed })
  await act(async () => listed.turns(1))
  expect(await lists(voice('jpn', false, true), voice('jpn'))).toBe(1)
  expect(await lists(voice('jpn', false, true), voice('jpn', true))).toBe(0)
})

it('two voices that say the same: the one that plays takes the place of the other', async () => {
  const { player, lists } = await title([['ja'], ['ja']])
  expect(await lists(voice('jpn', true, true), voice('jpn'))).toBe(1)
  expect(player.current.source?.next).toBe(1)
})

it('a commentary does not start in place of a voice that does not play', async () => {
  const { player, lists } = await title([['ja'], ['ja']])
  expect(
    await lists(voice('jpn', false, true, 'Comment'), voice('fre', true)),
  ).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(2))
})

it('her dub that does not play is looked for in another file that has it', async () => {
  const { player, lists } = await title([['pt-BR', 'ja'], ['ja'], ['pt-BR']], {
    profile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'original',
    },
  })
  expect(
    await lists(voice('por', true), voice('jpn', false, true)),
  ).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
})

it('also past the three files a play leaves for their voices', async () => {
  const { player, lists } = await title(
    Array.from({ length: 5 }, () => ['pt-BR', 'ja']),
    {
      profile: {
        preferredAudioLanguage: 'pt-BR',
        fallbackAudioLanguage: 'original',
      },
    },
  )
  for (const next of [2, 3, 4]) {
    await lists(voice('eng', false, true))
    await waitFor(() => expect(player.current.source?.next).toBe(next))
  }
  expect(
    await lists(voice('por', true), voice('jpn', false, true)),
  ).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(5))
})

it('an original refused only at its first segment goes to another file that has it', async () => {
  const { player, video, asked } = await title([['ja'], ['pt-BR'], ['ja']])
  await act(async () => {
    player.current.segments.lost('no_decoder', 415)
    void player.current.mediaFailed(video, 1)
  })
  await waitFor(() => expect(player.current.source?.next).toBe(3))
  expect(asked.at(-1)?.requestedAudio).toBe('ja')
})

it('the file beside the film is passed by, and says nothing of the film', async () => {
  const { player, video } = await title([['ja']])
  let answer: ReturnType<typeof player.current.playlistVoice> = {}
  await act(async () => {
    answer = player.current.playlistVoice('3'.repeat(64), [
      voice('por'),
      voice('jpn', true, true),
    ])
  })
  expect(answer.leaves).toBe(true)
  await act(async () => void player.current.mediaFailed(video, 1))
  await waitFor(() => expect(player.current.failure).toBeDefined())
  expect(player.current.failure?.message).not.toContain('voz')
})

it.each([
  ['motor_gone', 'O Motor do filmes parou de responder.'],
  ['session_gone', 'O Motor do filmes parou de responder.'],
  ['source_failed', 'A fonte parou de mandar o vídeo.'],
  ['segment_timeout', 'A fonte parou de mandar o vídeo.'],
  ['not_written', 'Libere espaço em disco'],
  ['refused', 'não consegue tocar a voz original'],
] as const)(
  'the next file with the original ends with what stopped it (%s)',
  async (reason, says) => {
    const { player, video, lists } = await title([['ja'], ['ja']])
    await lists(...MARKED)
    await waitFor(() => expect(player.current.source?.next).toBe(2))
    await act(async () => {
      player.current.segments.lost(reason)
      void player.current.mediaFailed(video, 2)
    })
    await waitFor(() => expect(player.current.failure?.message).toContain(says))
  },
)

it('exhausting the files never brings a known dub back for the original', async () => {
  const { player, lists } = await title([['ja'], ['ja'], ['ja']])
  for (const next of [2, 3]) {
    await lists(...DUBS)
    await waitFor(() => expect(player.current.source?.next).toBe(next))
  }
  expect(await lists(voice('eng', false, true))).toBeUndefined()
  await waitFor(() => expect(player.current.failure).toBeDefined())
  expect(player.current.source?.next).toBe(3)
})

it('the next episode waits for audio media, ignores init and keeps the last voice after a refusal', async () => {
  const show = { ...film, film: 'tt900898', episode: series().episode }
  const listed = new Voices('jpn', 'fre', 'eng')
  const { player, video } = await title([['ja']], { listed, anime: show })
  const next = () =>
    renderHook(() =>
      usePlayer(
        { ...show, episode: { ...show.episode, episode: 2, episodeId: 'tt2' } },
        () => {},
      ),
    ).result.current.viewing.audio
  const motor = turnsTo(2, 0, 'audio', video)
  const initial = next()
  await act(async () => {
    listed.turns(2)
    player.current.audioChosen('eng')
  })
  expect(next()).toBe(initial)
  await act(async () => {
    motor.sounds()
  })
  expect(next()).toBe('eng')
  await act(async () => {
    motor.engine.audioTrack = 1
    listed.turns(1)
    player.current.audioChosen('fre')
    motor.refuses()
    listed.turns(motor.engine.audioTrack)
  })
  expect(next()).toBe('eng')
})
