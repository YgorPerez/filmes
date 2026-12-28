// @vitest-environment happy-dom
// Transmitir by Finder's receiver (#4029), over a fake Cast API: from the tap
// to the remote, and what a lost session leaves here.
import { receiveFailures } from '@filmes/finder/failure-report'
import { liveController } from '@filmes/finder/live'
import {
  afterEach,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { fakeCast } from '../../test/fake-cast'
import type { BrowserLink } from './browser-link'
import { casting } from './cast-link'
import type { Shown } from './handing'
import { storyPlayer } from './player.fixture'

const viewer = { household: 'casa-do-bruno', person: 'bruno' }
let asked: object[]
let refuses: boolean
beforeEach(() => {
  asked = []
  refuses = false
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    asked.push(JSON.parse(body) as object)
    return refuses
      ? new Response('{}', { status: 503 })
      : Response.json({ code: `code-${asked.length}` })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const report = {
  type: 'state',
  film: 'tt9000101',
  playing: true,
  position: 60_000,
  duration: 900_000,
  generation: 1,
  sample: 4,
}

function player(cast: ReturnType<typeof fakeCast>) {
  const film = { stopped: false, gone: false }
  const told: string[] = []
  const seen: (Shown | undefined)[] = []
  const accepted: BrowserLink[] = []
  const offers: unknown[] = []
  const given = {
    player: {
      video: () => null,
      toTv: {
        ...storyPlayer.toTv,
        ready: () => true,
        hold: async () => {
          film.stopped = true
          return 60_000
        },
        goOn: () => void (film.stopped = false),
        handOver: () => void (film.gone = true),
      },
    },
    film: 'tt9000101',
    details: undefined,
    tv: { viewer, accepted: (link: BrowserLink) => void accepted.push(link) },
    tell: (words: string) => void told.push(words),
  }
  const hand = casting(
    viewer,
    {
      now: () => given,
      offer: (offered) => void offers.push(offered),
      show: (shown) => void seen.push(shown),
    },
    cast.context,
  )
  return { hand, film, told, seen, accepted, offers }
}

/** The film is on the Chromecast, and the remote here. */
async function playing(cast = fakeCast()) {
  const set = player(cast)
  void set.hand.start()
  await settle()
  cast.says({ type: 'idle' })
  await settle()
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  cast.says(report)
  const { link } = set.accepted[0]!
  const remote = liveController(link.send)
  const now = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    return frame
  }
  return { ...set, cast, link, remote, now }
}

it('goes on on the Chromecast from the same place, with a code and nothing else of the person', async () => {
  const cast = fakeCast()
  const { hand, film, accepted, offers } = player(cast)
  expect(offers.at(-1)).toBe('tv')
  void hand.start()
  await settle()
  expect(film).toEqual({ stopped: true, gone: false })
  expect(cast.device.messages).toEqual([{ type: 'hello' }])
  cast.says({ type: 'idle' })
  await settle()
  expect(asked).toEqual([{ household: 'casa-do-bruno', film: 'tt9000101' }])
  expect(cast.last('title')).toEqual({
    type: 'title',
    code: 'code-1',
    film: 'tt9000101',
    position: 60_000,
    replace: false,
  })
  expect(film.gone).toBe(false)
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  expect(film.gone).toBe(true)
  expect(accepted[0]!.link.state().tv?.name).toBe('Chromecast da sala')
})

it('the remote pauses, seeks and turns the volume of what plays there', async () => {
  const { cast, link, remote, now } = await playing()
  remote.command(now(), 'pause')
  expect(cast.last('pause')).toEqual({
    type: 'pause',
    generation: 1,
    sample: 4,
  })
  cast.says({ ...report, playing: false, sample: 5 })
  expect(link.state().frame).toMatchObject({ playing: false })
  remote.command(now(), 'seek', 120_000)
  expect(cast.last('seek')).toEqual({
    type: 'seek',
    position: 120_000,
    generation: 1,
    sample: 5,
  })
  // A page has no say in the volume; the sender has.
  cast.says({
    type: 'screen',
    at: 'player',
    volume: { fixed: true, level: 0, max: 0, muted: false },
  })
  expect(link.state().screen?.volume).toEqual({
    fixed: false,
    level: 10,
    max: 20,
    muted: false,
  })
  link.send({ type: 'volume', do: 'up' })
  expect(link.state().screen?.volume?.level).toBe(11)
  link.send({ type: 'volume', do: 'mute' })
  expect(link.state().screen?.volume?.muted).toBe(true)
})

it('stopping ends the Cast session, and the grant with it', async () => {
  const { cast, link, accepted } = await playing()
  const ended = vi.fn<() => void>()
  accepted[0]!.ends!(ended)
  link.release()
  await settle()
  expect(cast.device.stopped).toBe(true)
  expect(ended).toHaveBeenCalledOnce()
  expect(asked.at(-1)).toEqual({ end: 'code-1' })
})

it('a session that is lost ends the remote and the grant', async () => {
  const { cast, link, accepted } = await playing()
  const ended = vi.fn<() => void>()
  accepted[0]!.ends!(ended)
  cast.end()
  await settle()
  expect(ended).toHaveBeenCalledOnce()
  expect(link.state().tv).toBeUndefined()
  expect(asked.at(-1)).toEqual({ end: 'code-1' })
})

it('a page that comes back to a session has its remote again', async () => {
  const cast = fakeCast()
  cast.resume()
  const { hand, accepted, seen } = player(cast)
  void hand.start()
  await settle()
  cast.says(report)
  await settle()
  // It asks before it takes the place of what is on.
  expect(seen.at(-1)).toMatchObject({ step: 'ask' })
  hand.answer(0)
  await settle()
  expect(cast.last('title')).toMatchObject({ code: 'code-1' })
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  expect(accepted).toHaveLength(1)
})

it('a Chromecast that is opening another title asks here, and one yes replaces it (#4921)', async () => {
  const cast = fakeCast()
  cast.resume()
  const { hand, accepted, seen, film } = player(cast)
  void hand.start()
  await settle()
  cast.says({ type: 'screen', at: 'player' })
  cast.says({ type: 'idle', loading: { film: 'tt9000102' } })
  await settle()
  expect(seen.at(-1)).toMatchObject({
    step: 'ask',
    title: 'Substituir o que está passando na TV?',
  })
  expect(cast.last('title')).toBeUndefined()
  hand.answer(0)
  await settle()
  expect(cast.last('title')).toMatchObject({ code: 'code-1', replace: true })
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  expect(film.gone).toBe(true)
  // Another page put its own title there.
  const { link } = accepted[0]!
  expect(link.state().notice).toBeUndefined()
  cast.says({ type: 'replaced', controller: 'site', film: 'tt9000101' })
  expect(link.state().notice).toMatch(/substituído/)
  expect(link.state().tv?.name).toBe('Chromecast da sala')
})

it('a code that comes late sends nothing over the title asked for after it', async () => {
  const { cast, link } = await playing()
  const codes: ((answer: Response) => void)[] = []
  vi.stubGlobal('fetch', (_: string, { body }: { body: string }) => {
    asked.push(JSON.parse(body) as object)
    return new Promise<Response>((answer) => codes.push(answer))
  })
  link.send({ type: 'title', film: 'tt9000102', replace: true })
  link.send({ type: 'title', film: 'tt9000103', replace: true })
  codes[1]!(Response.json({ code: 'second' }))
  await settle()
  codes[0]!(Response.json({ code: 'first' }))
  await settle()
  expect(cast.last('title')).toMatchObject({
    film: 'tt9000103',
    code: 'second',
  })
  // What it was good for is over.
  expect(asked.at(-1)).toEqual({ end: 'first' })
})

it('the film stays here when no device is chosen, or none answers', async () => {
  const gaveUp = fakeCast()
  gaveUp.device.refuses = 'cancel'
  const none = player(gaveUp)
  await none.hand.start()
  expect(none.film.stopped).toBe(false)
  expect(none.told).toEqual([])

  const failing = fakeCast()
  failing.device.refuses = 'timeout'
  const failed = player(failing)
  await failed.hand.start()
  expect(failed.film.stopped).toBe(false)
  expect(failed.told).toEqual([
    'Não foi possível conectar ao Chromecast. Veja se ele está ligado e tente de novo.',
  ])

  const silent = fakeCast()
  const waits = player(silent)
  void waits.hand.start()
  await settle()
  expect(waits.film.stopped).toBe(true)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(waits.film).toEqual({ stopped: false, gone: false })
  expect(silent.device.stopped).toBe(true)
})

it('with no code from the site the film goes on here', async () => {
  refuses = true
  const cast = fakeCast()
  const { hand, film, told } = player(cast)
  void hand.start()
  await settle()
  cast.says({ type: 'idle' })
  await settle()
  expect(cast.last('title')).toBeUndefined()
  expect(film).toEqual({ stopped: false, gone: false })
  expect(told).toHaveLength(1)
})

it('what fails is told by its kind, with the code Google gave or the status of the site', async () => {
  const send = vi.fn<Parameters<typeof receiveFailures>[0]['send']>()
  const stop = receiveFailures({ leaves: async () => true, send })
  onTestFinished(stop)
  const told = () =>
    send.mock.calls.map(([failure]) => [failure.code, failure.steps?.[0]])

  const failing = fakeCast()
  failing.device.refuses = 'receiver_unavailable'
  await player(failing).hand.start()
  const gaveUp = fakeCast()
  gaveUp.device.refuses = 'cancel'
  await player(gaveUp).hand.start()
  expect(told()).toEqual([
    ['error', { step: 'cast_connect', ago: 0, reason: 'receiver_unavailable' }],
  ])

  send.mockClear()
  const { cast, link } = await playing()
  const session = cast.context.getCurrentSession()!
  session.sendMessage = () => Promise.reject('session_error')
  session.setVolume = () => Promise.reject('timeout')
  link.send({ type: 'cancel' })
  link.send({ type: 'volume', do: 'up' })
  refuses = true
  cast.end()
  await settle()
  expect(told()).toEqual([
    ['error', { step: 'cast_message', ago: 0, reason: 'session_error' }],
    ['error', { step: 'cast_volume', ago: 0, reason: 'timeout' }],
    ['refused_503', { step: 'cast_grant', ago: 0, status: 503 }],
  ])
  expect(JSON.stringify(send.mock.calls)).not.toContain('tt9000101')
})
