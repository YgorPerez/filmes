// @vitest-environment happy-dom
// What she picks while the title opens (#3466).
import {
  usePlayer,
  styledDefault,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { appearanceOf } from '@filmes/finder/subtitle-appearance'
import {
  act,
  cleanup,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { SubtitleCues } from './subtitle-cue'

type Body = Record<string, unknown>
let asked: { body: Body; answer: (source: object) => Promise<void> }[]
let sent: { url: string; body: Body }[]

const FILE = 'a'.repeat(64)
const found = (url: string, audio = 'pt-BR') => ({
  url: 'https://link.example/' + url,
  fileId: FILE,
  next: 1,
  sources: [1],
  sourceDetails: [{ next: 1, fileId: FILE, audio: [audio] }],
  audio: [audio],
})

beforeEach(() => {
  localStorage.clear()
  asked = []
  sent = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Body
    sent.push({ url, body })
    if (url.endsWith('posicao'))
      return Promise.resolve(Response.json({ position: 0, revisions: [1] }))
    if (!url.endsWith('resolver'))
      return Promise.resolve(Response.json({ subtitles: [] }))
    return new Promise<Response>((resolve) =>
      asked.push({
        body,
        answer: (source) =>
          act(async () => resolve(Response.json(source))) as Promise<void>,
      }),
    )
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(props: FilmPlayerProps = film) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  let detach: (() => void) | undefined
  return {
    player: () => result.current,
    video,
    play: () => act(async () => void result.current.play(0)),
    pick: (act_: (viewing: typeof result.current.viewing) => void) =>
      act(async () => act_(result.current.viewing)),
    /** The source's file opens, with no frame yet. */
    attach: () =>
      act(async () => {
        Object.assign(video, { readyState: 1 })
        detach = result.current.attach(video)
      }),
    /** The element shows the source's first frame. */
    show: () =>
      act(async () => {
        detach = result.current.attach(video)
        Object.assign(video, { readyState: 4 })
        result.current.loaded(video)
        result.current.recovered()
      }),
    leave: () =>
      act(async () => {
        detach?.()
        unmount()
      }),
  }
}

it('anime follows its own audio setting and an exception stays with one show', async () => {
  const anime = {
    ...film,
    details: { anime: true, title: 'Anime' },
    profile: {
      ...film.profile,
      preferredAudioLanguage: 'es',
      animeAudio: 'subtitled',
    },
    episode: { season: 1, episode: 1, episodeId: 'tt1', code: 'S01E01' },
  }
  const first = open(anime)
  await first.play()
  expect(asked[0]?.body.audio).toBe('original')
  await first.pick((viewing) => viewing.pickAudio('en'))
  expect(
    sent.find(({ url }) => url.endsWith('audio-anime'))?.body,
  ).toMatchObject({ person: film.person, film: film.film, language: 'en' })
  await first.leave()
  const next = open({
    ...anime,
    episode: { ...anime.episode, episode: 2, episodeId: 'tt2' },
  })
  expect(next.player().viewing.audio).toBe('en')
  expect(
    open({
      ...anime,
      film: 'tt3',
      profile: { ...anime.profile, animeAudio: 'dubbed' },
    }).player().viewing.audio,
  ).toBe('pt-BR')
  expect(
    open({ ...anime, details: { title: 'Film' } }).player().viewing.audio,
  ).toBe('es')
  expect(open({ ...anime, profile: film.profile }).player().viewing.audio).toBe(
    'pt-BR',
  )
  expect(
    open({
      ...anime,
      profile: { ...anime.profile, animeVoices: { [film.film]: 'ja' } },
    }).player().viewing.audio,
  ).toBe('ja')
})

it('a newly loaded profile can restore the voice this browser previously changed', async () => {
  const fresh = () => ({
    ...film,
    details: { anime: true, title: 'Anime' },
    profile: {
      ...film.profile,
      animeAudio: 'dubbed',
      animeVoices: { [film.film]: 'ja' },
    },
    episode: { season: 1, episode: 1, episodeId: 'tt1', code: 'S01E01' },
  })
  const first = open(fresh())
  await first.play()
  await first.pick((v) => v.pickAudio('en'))
  await first.leave()
  expect(open(fresh()).player().viewing.audio).toBe('ja')
})

it('styled signs follow the voice even when a full external subtitle is already showing', () => {
  const video = document.createElement('video')
  const external = {
    kind: 'subtitles',
    mode: 'showing',
    id: 'finder-hash-0',
    language: 'pt-BR',
    label: 'external',
  }
  Object.defineProperty(video, 'textTracks', { value: [external] })
  const signs = { language: 'pt', label: 'Signs', url: 'signs.ass' }
  const dialogue = { language: 'pt', label: 'Full', url: 'full.ass' }
  const profile = { ...film.profile, animeAudio: 'dubbed' }
  expect(styledDefault(video, [dialogue, signs], profile, 'por')).toBe(signs)
  expect(styledDefault(video, [signs, dialogue], profile, 'ja')).toBeUndefined()
  expect(styledDefault(video, [signs], profile, 'ja')).toBeUndefined()
  external.language = 'por'
  const exact = { ...dialogue, language: 'pt-BR' }
  expect(styledDefault(video, [signs, exact], film.profile, 'ja')).toBe(exact)
})

it('another voice searches again at once, and the late answer is dropped', async () => {
  const opened = open()
  await opened.play()
  expect(asked.map(({ body }) => body.audio)).toEqual(['pt-BR'])
  await opened.pick((viewing) => viewing.pickAudio('en'))
  expect(asked.map(({ body }) => body.audio)).toEqual(['pt-BR', 'en'])
  expect(opened.player().viewing.audio).toBe('en')
  await asked[0]!.answer(found('late'))
  expect(opened.player().source).toBeUndefined()
  await asked[1]!.answer(found('hers', 'en'))
  expect(opened.player().source?.url).toBe('https://link.example/hers')
})

it('another quality searches again with it, also when a source was starting', async () => {
  const opened = open()
  await opened.play()
  await asked[0]!.answer(found('first'))
  expect(opened.player().source).toBeDefined()
  await opened.pick((viewing) => viewing.pickQuality(720))
  expect(opened.player().source).toBeUndefined()
  expect(opened.player().pending).toBe(true)
  expect(asked).toHaveLength(2)
  expect(asked[1]!.body).toMatchObject({ exactQuality: 720, anyAudio: true })
  expect(opened.player().pickedQuality).toBe(720)
})

it('another subtitle restarts nothing, and shows with the film', async () => {
  const opened = open()
  await opened.play()
  await opened.pick((viewing) => viewing.pickSubtitles('es'))
  expect(asked).toHaveLength(1)
  await asked[0]!.answer(found('first'))
  expect(opened.player().source?.url).toBe('https://link.example/first')
  expect(opened.player().viewing).toMatchObject({
    subtitles: 'es',
    picked: true,
  })
  // The subtitles are asked for once the file opens, hers first.
  await opened.attach()
  const listed = () =>
    sent
      .filter(({ url }) => url.endsWith('legendas'))
      .map(({ body }) => [body.language, body.subtitleFallbacks])
  await waitFor(() => expect(listed()).toEqual([['es', ['pt-BR']]]))
  await opened.pick((viewing) => viewing.pickSubtitles('fr'))
  await waitFor(() => expect(listed().at(-1)).toEqual(['fr', ['pt-BR']]))
  await opened.pick((viewing) => viewing.pickSubtitles(null))
  expect(opened.player().viewing.subtitles).toBeNull()
  expect(asked).toHaveLength(1)
})

it('the choices hold for this viewing: the next one is the profile’s', async () => {
  const opened = open()
  await opened.play()
  await opened.pick((viewing) => viewing.pickAudio('en'))
  await asked[1]!.answer(found('hers', 'en'))
  await opened.show()
  await opened.leave()
  expect(sent.some(({ url }) => /perfil|reproducao/.test(url))).toBe(false)
  asked = []
  const next = open()
  await next.play()
  // Not from the link found for the other voice.
  expect(next.player().source).toBeUndefined()
  expect(asked.map(({ body }) => body.audio)).toEqual(['pt-BR'])
  expect(next.player().viewing.audio).toBe('pt-BR')
})

it('closing the player saves the place', async () => {
  const opened = open()
  await opened.play()
  await asked[0]!.answer(found('first'))
  await opened.show()
  opened.video.currentTime = 620
  await act(async () => opened.player().leave())
  expect(opened.player()).toMatchObject({
    source: undefined,
    pending: false,
    left: { position: 620_000 },
  })
  expect(
    sent.filter(({ url }) => url.endsWith('posicao')).map((s) => s.body),
  ).toContainEqual(expect.objectContaining({ position: 620_000 }))
})

it('closing the player gives the search up', async () => {
  const opened = open()
  await opened.play()
  await opened.pick((viewing) => viewing.pickAudio('en'))
  await act(async () => opened.player().leave())
  await asked[1]!.answer(found('late', 'en'))
  expect(opened.player()).toMatchObject({ source: undefined, pending: false })
  expect(opened.player().viewing.audio).toBe('pt-BR')
})

it('a late play cannot undo a pause and the last seek wins', async () => {
  const opened = open()
  const { video, player } = opened
  const late = Promise.withResolvers<void>()
  let paused = true
  Object.defineProperty(video, 'paused', { get: () => paused })
  video.play = async () => {
    await late.promise
    paused = false
  }
  video.pause = () => {
    paused = true
  }
  await opened.play()
  await asked[0]!.answer(found('first'))
  await opened.show()
  await act(async () => {
    video.currentTime = 125
    player().seeking(video)
    video.currentTime = 135
    player().seeking(video)
    player().save(video)
    late.resolve()
  })
  expect(video.paused).toBe(true)
  await act(async () => {
    player().seeked(video)
    video.currentTime = 125
    player().seeked(video)
  })
  expect(video.currentTime).toBe(135)
  expect(sent.filter(({ body }) => body.position === 125_000)).toEqual([])
  await opened.leave()
})

it('ending and reconnecting save completion once and ignore detached media', async () => {
  const { play, player, video, show, leave } = open()
  await play()
  await asked[0]!.answer(found('first'))
  await show()
  await act(async () => {
    video.currentTime = 5500
    player().track(video)
  })
  await act(async () => {
    video.currentTime = 6000
    player().end(video)
    window.dispatchEvent(new Event('online'))
  })
  await leave()
  const progress = () =>
    sent
      .filter(({ body }) => 'checkpoint' in body)
      .map(({ body }) => body.position)
  expect(progress()).toEqual([0])
  await act(async () => {
    video.currentTime = 55
    player().save(video)
  })
  expect(progress()).toEqual([0])
})

it('starts the one track that says no language when the source promised hers (#5556)', async () => {
  const opening = open({
    ...film,
    profile: {
      ...film.profile,
      preferredAudioLanguage: 'en',
      audioLanguages: ['en', 'pt-BR'],
    },
  })
  const dubbed = { language: 'pt', enabled: true }
  const unnamed = { language: '', enabled: false }
  const voices = Object.assign(new EventTarget(), [dubbed, unnamed], {
    length: 2,
  })
  Object.defineProperty(opening.video, 'audioTracks', { value: voices })
  await opening.play()
  const source = found('dual', 'en')
  await asked[0]!.answer({ ...source, audio: ['pt-BR', 'en'] })
  await opening.show()
  opening.video.dispatchEvent(new Event('loadedmetadata'))
  expect([dubbed.enabled, unnamed.enabled]).toEqual([false, true])
})

it.each(['change', 'addtrack'])(
  'keeps only the chosen dialogue when HLS enables another track on %s',
  async (event) => {
    const opening = open({
      ...film,
      profile: { ...film.profile, preferredAudioLanguage: 'original' },
    })
    function dialogue(language: string, id: string, startTime: number) {
      const cue = {
        startTime,
        endTime: startTime + 2.28,
        text: language,
        line: 'auto',
        position: 'auto',
        getCueAsHTML: () => document.createTextNode(language),
      }
      return Object.assign(new EventTarget(), {
        id,
        language,
        kind: 'subtitles',
        mode: 'disabled',
        cues: [cue],
      })
    }
    const english = dialogue('eng', 'file', 3)
    const brazilian = dialogue('pt-BR', 'finder-imdb-0', 0.288)
    const tracks = [english, brazilian]
    if (event === 'addtrack') tracks.reverse()
    const text = Object.assign(new EventTarget(), tracks, { length: 2 })
    Object.defineProperty(opening.video, 'textTracks', { value: text })
    await opening.play()
    await asked[0]!.answer({
      ...found('original', 'en'),
      originalAudio: ['en'],
    })
    await opening.show()
    opening.video.currentTime = 2.007
    const overlay = render(
      <SubtitleCues
        video={opening.video}
        room={{ top: 0, bottom: 0 }}
        appearance={appearanceOf(film.profile)}
        sample={false}
      />,
    )
    function enable(track: typeof english) {
      act(() => {
        track.mode = 'showing'
        text.dispatchEvent(new Event(event))
      })
    }
    enable(english)
    expect(overlay.container.textContent).toBe('pt-BR')
    expect(english.mode).toBe('disabled')
    act(() => {
      opening.video.currentTime = 4
      opening.video.dispatchEvent(new Event('timeupdate'))
    })
    expect(overlay.container.textContent).toBe('')
    await opening.pick((viewing) => viewing.pickSubtitles('eng'))
    enable(brazilian)
    expect(overlay.container.textContent).toBe('eng')
    expect(brazilian.mode).toBe('disabled')
    await opening.pick((viewing) => viewing.pickSubtitles(null))
    const late = dialogue('eng', 'late', 3)
    Object.assign(text, { 2: late, length: 3 })
    enable(late)
    expect(overlay.container.textContent).toBe('')
    expect(late.mode).toBe('disabled')
    expect(asked).toHaveLength(1)
    await opening.leave()
  },
)

it('starts the original without text and follows late Brazilian dialogue until a manual choice', async () => {
  const opening = open({
    ...film,
    profile: {
      ...film.profile,
      preferredAudioLanguage: 'original',
      audioLanguages: ['original'],
      onlyAudioLanguages: true,
    },
  })
  const audio = { language: 'ja', enabled: false }
  const voices = Object.assign(new EventTarget(), [audio], { length: 1 })
  const text = Object.assign(new EventTarget(), { length: 0 })
  Object.defineProperties(opening.video, {
    textTracks: { value: text },
    audioTracks: { value: voices },
  })
  await opening.play()
  await asked[0]!.answer({ ...found('original', 'ja'), originalAudio: ['ja'] })
  await opening.show()
  opening.video.dispatchEvent(new Event('loadedmetadata'))
  expect(audio.enabled).toBe(true)
  opening.video.currentTime = 23
  function arrive(language: string, id: string, mode = 'disabled') {
    const track = { id, language, kind: 'subtitles', mode }
    Object.assign(text, { [text.length++]: track })
    text.dispatchEvent(new Event('addtrack'))
    return track
  }
  const english = arrive('eng', 'default', 'showing')
  expect(english.mode).toBe('disabled')
  const generic = arrive('pt', 'file')
  expect(generic.mode).toBe('showing')
  const exact = arrive('pt-BR', 'finder-imdb-0')
  expect(exact.mode).toBe('showing')
  exact.mode = 'disabled'
  generic.mode = 'showing'
  text.dispatchEvent(new Event('change'))
  expect(arrive('pt-BR', 'finder-hash-1').mode).toBe('disabled')
  expect(generic.mode).toBe('showing')
  generic.mode = 'disabled'
  text.dispatchEvent(new Event('change'))
  expect(arrive('pt-BR', 'file2').mode).toBe('disabled')
  expect(opening.video.currentTime).toBe(23)
  expect(audio.enabled).toBe(true)
  await opening.leave()
})
