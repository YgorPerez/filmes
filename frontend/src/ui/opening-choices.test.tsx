// @vitest-environment happy-dom
// What she picks while the title opens (#3466).
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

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

function open() {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() => usePlayer(film, () => {}))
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
