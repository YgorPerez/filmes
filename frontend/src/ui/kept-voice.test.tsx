// @vitest-environment happy-dom
// The voice the next play starts from (#6130): the one she picked by hand, and
// never one that the player chose.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { startFile, leaveStart } from './file-start'
import { film } from './film-props.fixture'

vi.mock('./open-file', async (load) => ({
  ...(await load<object>()),
  openTracks: async (url: string) => ({
    reader: 'page',
    tracks: [
      {
        id: 1,
        position: 1,
        language: 'en',
        role: url.endsWith('/main') ? 'main' : 'commentary',
      },
    ],
    dispose: () => undefined,
  }),
}))

const requests: object[] = []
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
  requests.length = 0
  localStorage.clear()
  original = ['de']
  said = undefined
  other = 'en'
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    requests.push(JSON.parse(init!.body as string) as object)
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
async function plays(
  said: string[],
  props: FilmPlayerProps = asksOriginal(),
  opening?: string,
) {
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  if (opening) await act(async () => result.current.viewing.pickAudio(opening))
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
    reader: () => result.current.fileStart(),
    recover: () => act(async () => result.current.recovered()),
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
    reads: (language: string, aside?: boolean) =>
      act(async () =>
        result.current.audioChosen(language, undefined, undefined, aside),
      ),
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

/** An episode of a show, for who asks for the original. */
const episode = (
  number: number,
  more: Partial<FilmPlayerProps['profile']> = {},
  rest: Partial<FilmPlayerProps> = {},
): FilmPlayerProps => ({
  ...asksOriginal(more),
  episode: {
    season: 1,
    episode: number,
    episodeId: `tt900000${number}`,
    code: `S01E0${number}`,
  },
  ...rest,
})
const ALL = ['ru', 'en', 'de']

describe('the next episode (#6162)', () => {
  it.each(['main', 'commentary'])(
    'only dialogue confirms a first embedded track with role %s',
    async (role) => {
      const page = await plays(['de'], episode(1))
      await page.asks('en')
      await page.shows([])
      const video = document.createElement('video')
      const reader = page.reader()
      const played = vi.fn<typeof reader.plays>(reader.plays)
      await act(async () => {
        startFile(video, 'https://link.example/' + role, () => ({
          time: 0,
          languages: ['en'],
          plays: played,
        }))
        await waitFor(() => expect(played).toHaveBeenCalled())
      })
      await page.recover()
      leaveStart(video)
      await page.leave()
      expect((await plays(ALL, episode(2))).on()).toBe(
        role === 'main' ? 'en' : 'de',
      )
    },
  )

  it('reads and forgets a manual file under an inherited voice', async () => {
    const first = await plays(ALL, episode(1))
    await first.picks('en')
    await first.leave()
    const second = await plays(ALL, episode(2))
    await second.asks()
    await second.shows(['und'])
    await second.leave()
    const kept = () =>
      Object.keys(localStorage).find(
        (key) => key.startsWith('finder:last:') && key.includes('tt9000002'),
      )
    expect(kept()).toBeDefined()
    requests.length = 0
    const { result } = renderHook(() => usePlayer(episode(2), () => {}))
    await act(() => result.current.play(0))

    expect(requests).toContainEqual(
      expect.objectContaining({ preferredFile: OTHER, handPicked: true }),
    )
    await act(() => result.current.chooseQuality(720))
    expect(kept()).toBeUndefined()
  })

  it('keeps each episode under her profile when the inherited voice changes', async () => {
    const tracks = [...ALL, 'fr', 'es']
    for (const [at, code] of ['en', 'fr', 'es'].entries()) {
      const page = await plays(tracks, episode(at + 1))
      await page.picks(code)
      await page.leave()
    }
    expect((await plays(tracks, episode(2))).on()).toBe('fr')
  })

  it.each([undefined, 'fr'])(
    'commentary cannot confirm a missing voice after a previous pick of %s',
    async (prior) => {
      const page = await plays(['ru', 'de', 'fr'], episode(1))
      if (prior) await page.picks(prior)
      await page.asks('en')
      await page.shows(['ru', 'en Commentary'])
      await page.picks('en Commentary')
      await page.leave()
      const key = Object.keys(localStorage).find((k) =>
        k.startsWith('finder:last:'),
      )!
      const last = JSON.parse(localStorage.getItem(key)!) as {
        voice?: string
        picked?: boolean
      }
      expect(last.voice).toBe(prior)
      expect(last.picked).toBeUndefined()
      expect((await plays([...ALL, 'fr'], episode(2))).on()).toBe(prior ?? 'de')
    },
  )

  it.each(['before', 'after'])(
    'a read %s the old player detached cannot confirm a reopened file',
    async (when) => {
      const first = await plays(['ru', 'de'], episode(1))
      await first.asks('en')
      await first.shows([])
      const old = first.reader()
      if (when === 'before') old.plays?.('en')
      await first.shows(['und'])
      if (when === 'after') old.plays?.('en')
      await first.recover()
      await first.leave()
      expect((await plays(ALL, episode(2))).on()).toBe('de')
    },
  )

  it.each(['picks', 'turnTo', 'reads'] as const)(
    'starts in the voice she %s, before the one before it is gone, and so does the one after',
    async (way) => {
      const first = await plays(ALL, episode(1))
      await first[way]('en')
      const second = await plays(ALL, episode(2))
      expect(second.on()).toBe('en')
      await first.leave()
      await second.leave()
      expect((await plays(ALL, episode(3))).on()).toBe('en')
    },
  )

  it('starts in the one that already played, once she picks it', async () => {
    const first = await plays(['ru', 'en'], episode(1))
    await first.picks('en')
    expect((await plays(ALL, episode(2))).on()).toBe('en')
  })

  it.each([
    { tracks: ['ru'], picked: false },
    { tracks: ['und'], picked: false },
    { tracks: [], picked: false },
    { tracks: ['en Commentary'], picked: false },
    { tracks: ['ru', 'en'], picked: true },
  ])(
    'keeps the file and its requested voice only when heard in $tracks',
    async ({ tracks, picked }) => {
      const first = await plays(['ru', 'de'], episode(1))
      await first.asks('en')
      expect(first.file()).toBe(OTHER)
      await first.shows(tracks)
      await first.leave()
      const key = Object.keys(localStorage).find((k) =>
        k.startsWith('finder:last'),
      )!
      const last = JSON.parse(localStorage.getItem(key)!) as {
        fileId: string
        picked?: boolean
        voice?: string
      }
      expect(last.fileId).toBe(OTHER)
      expect(last.picked).toBe(picked || undefined)
      expect(last.voice).toBe(picked ? 'en' : undefined)
      expect((await plays(ALL, episode(2))).on()).toBe(picked ? 'en' : 'de')
    },
  )

  it('keeps an explicit file even with no identified voice', async () => {
    const first = await plays(['ru', 'de'], episode(1))
    await first.asks()
    await first.shows(['und'])
    await first.leave()
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith('finder:last'),
    )!
    expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({
      fileId: OTHER,
      picked: true,
      byHand: true,
    })
  })

  it.each([
    { where: 'same', tracks: ['fr', 'en'], expected: 'en' },
    { where: 'other', tracks: ['en'], expected: 'en' },
    { where: 'other', tracks: ['de'], expected: 'fr' },
    { where: 'other', tracks: ['und'], expected: 'fr' },
  ])(
    'a later pick in the $where file with $tracks follows a French opening pick',
    async ({ where, tracks, expected }) => {
      const first = await plays(
        where === 'same' ? tracks : ['fr'],
        episode(1),
        'fr',
      )
      expect(first.on()).toBe('fr')
      if (where === 'same') await first.picks('en')
      else {
        const stale = first.reader()
        await first.asks('en')
        await first.shows(tracks)
        stale.plays?.('fr')
        await first.recover()
      }
      expect(first.file()).toBe(where === 'same' ? ID : OTHER)
      await first.leave()
      expect((await plays([...ALL, 'fr'], episode(2))).on()).toBe(expected)
    },
  )

  it('reopens in the last native choice after a confirmed opening pick', async () => {
    const first = await plays(ALL, episode(1))
    await first.picks('en')
    await first.leave()
    const again = await plays([...ALL, 'fr'], episode(1), 'fr')
    expect(again.on()).toBe('fr')
    await again.picks('en')
    await again.leave()
    expect((await plays([...ALL, 'fr'], episode(1))).on()).toBe('en')
  })

  it('starts in the voice another file brought', async () => {
    const first = await plays(['ru', 'de'], episode(1))
    await first.asks('en')
    await first.shows(['ru', 'en'])
    expect((await plays(ALL, episode(2))).on()).toBe('en')
  })

  it('goes back to hers after one that only played, or did not come', async () => {
    const first = await plays(['ru', 'en'], episode(1))
    expect(first.on()).toBe('en')
    expect((await plays(ALL, episode(2))).on()).toBe('de')
    other = 'ja'
    const third = await plays(['ru', 'de'], episode(3))
    await third.asks('ja')
    await third.shows(['ru'])
    expect((await plays(['ru', 'ja', 'de'], episode(4))).on()).toBe('de')
  })

  it('does not take the language of a commentary, which leaves the voice she had', async () => {
    const voices = ['ru', 'en Commentary', 'fr', 'de']
    const first = await plays(voices, episode(1))
    await first.picks('en Commentary')
    expect((await plays(ALL, episode(2))).on()).toBe('de')
    await first.picks('fr')
    await first.picks('en Commentary')
    expect((await plays([...ALL, 'fr'], episode(2))).on()).toBe('fr')
    await first.leave()
    // In an episode that began in the voice of the one before.
    const second = await plays([...voices, 'en'], episode(2))
    await second.picks('en Commentary')
    expect((await plays(voices, episode(3))).on()).toBe('fr')
    const again = await plays(voices)
    await again.picks('fr')
    await again.picks('en Commentary')
    await again.leave()
    expect((await plays(voices)).on()).toBe('fr')
    // The same episode, later.
    expect((await plays([...ALL, 'fr'], episode(1))).on()).toBe('fr')
  })

  it('nor of one the page plays by itself', async () => {
    const first = await plays(['ru'], episode(1))
    await first.reads('en', true)
    expect((await plays(ALL, episode(2))).on()).toBe('de')
  })

  it('nor for an anime dubbed or subtitled', async () => {
    const details = { anime: true, title: 'Anime' }
    const first = episode(1, { animeAudio: 'subtitled' }, { details })
    const page = await plays(['ru', 'en Commentary', 'de'], first)
    await page.picks('en Commentary')
    const next = { ...episode(2), details, profile: first.profile }
    const { result } = renderHook(() => usePlayer(next, () => {}))
    expect(result.current.viewing.audio).toBe('original')
    // There her voice is the profile's to keep, which says it anew.
    await page.picks('ru')
    const fresh = { ...next, profile: { ...first.profile } }
    const later = renderHook(() => usePlayer(fresh, () => {}))
    expect(later.result.current.viewing.audio).toBe('original')
  })

  it('keeps the region she asks for when the file only says the language', async () => {
    const hers = { preferredAudioLanguage: 'pt-BR' }
    const first = await plays(['en', 'pt'], episode(1, hers))
    await first.picks('pt')
    const { result } = renderHook(() => usePlayer(episode(2, hers), () => {}))
    expect(result.current.viewing.audio).toBe('pt-BR')
  })

  it('goes back to hers after a track with no language', async () => {
    const first = await plays(['ru', 'en', 'und'], episode(1))
    await first.picks('en')
    await first.picks('und')
    expect((await plays(ALL, episode(2))).on()).toBe('de')
  })

  it.each([
    ['another film', { ...asksOriginal(), film: 'tt9000202' }],
    ['another show', episode(2, {}, { film: 'tt9000202' })],
    ['another person', episode(2, {}, { person: 'ana' })],
    [
      'a profile whose languages changed',
      episode(2, { fallbackAudioLanguage: 'fr' }),
    ],
  ])('is not %s', async (_, next) => {
    const first = await plays(ALL, episode(1))
    await first.picks('en')
    expect((await plays(ALL, next)).on()).toBe('de')
  })

  it('has the voice ahead of her list with "Só estes" on, which limits the rest', async () => {
    const only = { audioLanguages: ['original'], onlyAudioLanguages: true }
    const first = await plays(ALL, episode(1, only))
    await first.picks('en')
    expect((await plays(ALL, episode(2, only))).on()).toBe('en')
    expect((await plays(['ru', 'de'], episode(3, only))).on()).toBe('de')
  })

  it('an episode played again starts in its own voice, and gives it to the next', async () => {
    const first = await plays([...ALL, 'fr'], episode(1))
    await first.picks('en')
    await first.leave()
    const second = await plays([...ALL, 'fr'], episode(2))
    await second.picks('fr')
    await second.leave()
    expect((await plays([...ALL, 'fr'], episode(1))).on()).toBe('en')
    expect((await plays([...ALL, 'fr'], episode(3))).on()).toBe('en')
  })

  it.each(
    [
      { voices: [...ALL, 'fr'], expected: 'fr' },
      { voices: ['de', 'en'], expected: 'en' },
      { voices: ['und'], expected: 'en' },
    ].flatMap((row) => [1, 2].map((next) => ({ ...row, next }))),
  )(
    'episode $next after a new French pick while reopening the same file with $voices carries only confirmed dialogue',
    async ({ voices, expected, next }) => {
      const first = await plays(ALL, episode(1))
      await first.picks('en')
      await first.leave()
      const again = await plays(voices, episode(1), 'fr')
      expect(again.file()).toBe(ID)
      expect(again.on()).toBe(voices.includes('fr') ? 'fr' : voices[0])
      await again.leave()
      expect((await plays([...ALL, 'fr'], episode(next))).on()).toBe(expected)
    },
  )

  it.each([
    ['pickAudio', 'en', ALL, 'en'],
    // Her answer to the question of "Só estes" is for one episode.
    ['acceptLanguage', 'en', ALL, 'fr'],
    ['pickAudio', 'original', ALL, 'de'],
    ['pickAudio', 'original', ['ru', 'fr'], 'fr'],
    // Then she turned to a track with no language.
    ['pickAudio', 'en', ALL, 'fr', 'und'],
  ] as const)(
    'after %s(%s) while this one opened, with %j in the file: %s',
    async (way, language, voices, starts, then?: string) => {
      const hers = { preferredAudioLanguage: 'fr' }
      const props = episode(1, hers)
      const { result } = renderHook(() => usePlayer(props, () => {}))
      await act(async () => {
        if (way === 'pickAudio') result.current.viewing.pickAudio(language)
        else result.current.acceptLanguage(language)
      })
      const video = document.createElement('video')
      const audioTracks = Object.assign(new EventTarget(), voices.map(voice), {
        length: voices.length,
      })
      Object.defineProperties(video, {
        readyState: { value: 4 },
        duration: { value: 6000 },
        audioTracks: { value: audioTracks },
      })
      await act(async () => {
        result.current.attach(video)
        result.current.loaded(video)
      })
      await act(
        async () => void video.dispatchEvent(new Event('loadedmetadata')),
      )
      await act(async () => result.current.recovered())
      if (then)
        await act(async () => {
          result.current.audioChosen(then)
          result.current.recovered()
        })
      const next = await plays([...ALL, 'fr'], episode(2, hers))
      expect(next.on()).toBe(starts)
    },
  )
})
