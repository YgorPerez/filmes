// @vitest-environment happy-dom
// Ver aqui (#3767) in the site's player: it opens at the TV's place, and
// saves nothing until the TV let go of its own.
import { playingNow } from '@filmes/finder/failure-report'
import { usePlayer } from '@filmes/finder/web-player'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vite-plus/test'
import { browserLink } from './browser-link'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'
import { bring } from './from-tv'

// The player is a file of its own, which the first play fetches.
beforeAll(() => Promise.all([import('./finder-player'), import('./tv-remote')]))

type Body = Record<string, unknown>
let places: Body[]
let saved: { position: number; revisions: number[] }
let down: boolean

beforeEach(() => {
  localStorage.clear()
  places = []
  saved = { position: 120_000, revisions: [4] }
  down = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Body
    if (url.endsWith('posicao')) {
      if (down) return new Response(null, { status: 503 })
      places.push(body)
      if (typeof body.position === 'number')
        saved = {
          position: body.position,
          revisions: [saved.revisions[0]! + 1],
        }
      return Response.json(saved)
    }
    if (!url.endsWith('resolver')) return Response.json({})
    return Response.json({
      url: 'https://link.example/a',
      next: 1,
      sources: [],
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The title's page as she arrives from the remote. */
async function arriving() {
  let letGo!: (answered: boolean) => void
  const place = [754_000]
  const fromTv = {
    take: vi.fn<() => number | undefined>(() => place.shift()),
    shown: vi.fn<() => Promise<boolean>>(
      () => new Promise<boolean>((resolve) => (letGo = resolve)),
    ),
    gaveUp: vi.fn<() => void>(),
  }
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() =>
    usePlayer({ ...film, resumeNow: true, fromTv }, () => {}),
  )
  await waitFor(() => expect(result.current.source).toBeDefined())
  return {
    fromTv,
    video,
    unmount,
    player: () => result.current,
    letGo: (answered = true) => act(async () => letGo(answered)),
    show: (picture = true) =>
      act(async () => {
        result.current.attach(video)
        Object.assign(video, { readyState: 4 })
        result.current.loaded(video)
        result.current.recovered(picture)
      }),
    /** She pauses at `seconds`. */
    pause: (seconds: number) =>
      act(async () => {
        video.currentTime = seconds
        result.current.save(video)
      }),
  }
}

it('opens at the TV place, tells it at the first picture, and saves once it let go', async () => {
  const { fromTv, video, show, letGo, pause } = await arriving()
  expect(fromTv.shown).not.toHaveBeenCalled()
  await show()
  expect(video.currentTime).toBe(754)
  expect(fromTv.shown).toHaveBeenCalledOnce()
  await pause(760)
  expect(places).toEqual([])
  // The TV saved its own last.
  saved = { position: 770_000, revisions: [5] }
  await letGo()
  // Its place moves nobody here.
  expect(video.currentTime).toBe(760)
  await pause(780)
  expect(places.at(-1)).toMatchObject({ position: 780_000, revisions: [5] })
  expect(fromTv.gaveUp).not.toHaveBeenCalled()
})

it('a place that cannot be read then is read again, and the film goes on', async () => {
  const { show, letGo, pause, player } = await arriving()
  await show()
  vi.useFakeTimers()
  down = true
  await letGo()
  await pause(780)
  expect(places).toEqual([])
  expect(player().failure).toBeUndefined()
  down = false
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  await pause(790)
  expect(places.at(-1)).toMatchObject({ position: 790_000, revisions: [4] })
})

it('closed before the picture, the TV goes on, and the next play here is as always', async () => {
  const { fromTv, video, player, show } = await arriving()
  await act(async () => player().leave())
  expect(fromTv.gaveUp).toHaveBeenCalledOnce()
  expect(fromTv.shown).not.toHaveBeenCalled()
  expect(places).toEqual([])
  await act(() => player().play(0))
  await show()
  expect(video.currentTime).toBe(120)
  expect(fromTv.shown).not.toHaveBeenCalled()
})

it('leaving the page before the picture is giving up too', async () => {
  const { fromTv, unmount } = await arriving()
  unmount()
  expect(fromTv.gaveUp).toHaveBeenCalledOnce()
  expect(places).toEqual([])
})

/** What this play would say of `step` in a Relatório de falha. */
const reasons = (step: string) =>
  playingNow()?.[0]
    .steps?.filter((each) => each.step === step)
    .map((each) => each.reason)

it('a TV that never answered, and a place not read, leave their kind once', async () => {
  const { show, letGo } = await arriving()
  await show()
  vi.useFakeTimers()
  down = true
  await letGo(false)
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(reasons('from_tv')).toEqual(['no_answer', 'http_503'])
})

it('a file with sound and no picture did not open here: the TV goes on, and this player stops', async () => {
  const { fromTv, player, show, pause } = await arriving()
  await show(false)
  expect(fromTv.shown).not.toHaveBeenCalled()
  expect(fromTv.gaveUp).toHaveBeenCalledOnce()
  expect(player().failure).toMatchObject({
    mediaFailed: true,
    code: 'media_decoding_format_unsupported',
    message: 'Não foi possível abrir aqui. O título continua na TV.',
  })
  await pause(780)
  expect(places).toEqual([])
  expect(reasons('from_tv')).toEqual(['no_picture'])
})

it('the player on the page tells sound alone from a film', async () => {
  const connection = browserLink(film)
  const { link } = connection
  const send = vi.spyOn(link, 'send')
  link.follow(film)
  link.receive({ type: 'connected', tv: 'sala', name: 'TV da sala' })
  bring(connection, { film: film.film, position: 754_000 })
  render(<FilmPlayer {...film} resumeNow />)
  const video = await screen.findByLabelText('Reprodução do filme')
  await act(async () => void fireEvent(video, new Event('playing')))
  await screen.findByText(
    'Não foi possível abrir aqui. O título continua na TV.',
  )
  // The remote of the TV, which goes on, comes under it.
  await screen.findByRole('button', { name: 'Sair do controle' })
  expect(send).not.toHaveBeenCalled()
})

it('a film the browser does not play again after a refusal waits for her, and says why', async () => {
  const { show, letGo, player, video } = await arriving()
  await show()
  await letGo()
  Object.defineProperty(video, 'paused', { value: false, writable: true })
  video.pause = () => Object.assign(video, { paused: true })
  const focus = vi.spyOn(video, 'focus')
  let kept: number | undefined
  await act(async () => {
    kept = await player().toTv.hold()
  })
  expect(kept).toBe(754_000)
  video.play = () => Promise.reject(new DOMException('', 'NotAllowedError'))
  await act(async () => player().toTv.goOn('declined'))
  expect(focus).toHaveBeenCalledOnce()
  expect(reasons('to_tv')).toEqual(['declined'])
  expect(reasons('play')).toEqual(['not_allowed_error'])
  // The place it could not keep is another reason.
  down = true
  Object.assign(video, { currentTime: 800 })
  await act(async () => {
    kept = await player().toTv.hold()
  })
  expect(kept).toBeUndefined()
  expect(reasons('to_tv')).toEqual(['declined', 'http_503'])
})
