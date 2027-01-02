// @vitest-environment happy-dom
import { playbackClock } from '../../test/playback-clock'
// Transmitir by Finder's receiver (#4029), over a fake Cast API: from the tap
// to the remote, and what a lost session leaves here.
import { forgetFiles } from '@filmes/finder/forget-links'
import { latestCode, playbackCodes } from '@filmes/finder/playback-code'
import { receiveFailures } from '@filmes/finder/failure-report'
import { liveController } from '@filmes/finder/live'
import type { PanelFrame } from '@filmes/finder/remote-panels'
import {
  afterEach,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { fakeCast, isStart } from '../../test/fake-cast'
import type { BrowserLink } from './browser-link'
import { casting, castLink } from './cast-link'
import { configureCast } from './cast-sender'
import type { Shown } from './handing'
import { storyPlayer } from './player.fixture'

const viewer = { household: 'casa-do-bruno', person: 'bruno' }
let asked: object[]
let refuses: boolean
beforeEach(() => {
  asked = []
  refuses = false
  playbackClock()
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    if (isStart(body)) return new Response(null, { status: 204 })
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

function player(
  cast: ReturnType<typeof fakeCast>,
  details?: { title: string; secondTitle?: string },
) {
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
    details,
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
  return { hand, film, told, seen, accepted, offers, given }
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

it.each(['logout', 'new play', 'cancelled'] as const)(
  'a delayed Cast selection cannot restore a code after %s',
  async (change) => {
    await forgetFiles(localStorage)
    onTestFinished(() => forgetFiles(localStorage))
    const cast = fakeCast()
    const boot = Promise.withResolvers<void>()
    cast.device.boots = boot.promise
    const sender = castLink(viewer, cast.context, () => undefined)
    onTestFinished(sender.connection.watch())
    const pending = sender.connect()
    if (change === 'cancelled') sender.gaveUp()
    if (change === 'logout') await forgetFiles(localStorage)
    if (change === 'new play')
      playbackCodes().rememberCode('b'.repeat(32), viewer.person)
    const expected = await latestCode(viewer.person)
    boot.resolve()
    await pending
    expect(await latestCode(viewer.person)).toEqual(expected)
  },
)

it('an old sender opening the picker after logout cannot write into a new login', async () => {
  const cast = fakeCast()
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  await forgetFiles(localStorage)
  onTestFinished(() => forgetFiles(localStorage))
  const fresh = 'c'.repeat(32)
  playbackCodes().rememberCode(fresh, viewer.person)
  expect(await sender.connect()).toEqual({ is: 'connected' })
  expect((await latestCode(viewer.person))?.code).toBe(fresh)
})

it('rejects a late Web Receiver launch after cancellation (#5590)', async () => {
  const cast = fakeCast()
  const boot = Promise.withResolvers<void>()
  cast.device.boots = boot.promise
  const sender = castLink(viewer, cast.context, () => undefined)
  const { link } = sender.connection
  link.follow(viewer)
  const pending = sender.connect(() => ({ film: report.film, position: 0 }))
  sender.gaveUp()
  link.leave()
  boot.resolve()
  expect(await pending).toEqual({ is: 'cancelled' })
  cast.says({ type: 'idle' })
  await settle()
  expect(asked).toEqual([])
  expect(cast.device.messages).toEqual([])
})

it('never exposes a cancelled picker result to a page that kept watching', async () => {
  const cast = fakeCast()
  const boot = Promise.withResolvers<void>()
  cast.device.boots = boot.promise
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  const pending = sender.connect()
  sender.gaveUp()
  boot.resolve()
  expect(await pending).toEqual({ is: 'cancelled' })
  expect(sender.connection.link.state().tvs).toEqual([])
  expect(cast.device.messages).toEqual([])
})

it('finishes one authorization across a reconnect and sends its return token only to that receiver', async () => {
  const gives = slowCodes()
  const cast = fakeCast()
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  await sender.connect()
  const { link } = sender.connection
  link.control(link.state().tvs![0]!.id)
  cast.says({ type: 'open', accepts: ['subtitles', 'quality'] })
  link.send({ type: 'title', film: report.film, position: report.position })
  cast.reconnect()
  gives(0, 'one-time')
  await settle()
  expect(cast.last('title')).toMatchObject({ code: 'one-time' })
  cast.says({ type: 'title', answer: 'opening' })
  cast.reconnect()
  expect(cast.last('hello')?.resume).toBe(cast.last('title')?.resume)
  expect(asked).toHaveLength(1)
  expect(cast.device.messages.filter((m) => m.type === 'title')).toHaveLength(1)
})

it('recovers a lost opening without playing again here or sending another title', async () => {
  const cast = fakeCast()
  const { hand, film, accepted } = player(cast)
  void hand.start()
  await settle()
  cast.says({ type: 'open' })
  cast.says({ type: 'idle' })
  await settle()
  const token = cast.last('title')?.resume
  expect(token).toMatch(/^[a-f0-9]{32}$/)
  cast.reconnect()
  expect(cast.last('hello')).toEqual({ type: 'hello', pendingResume: token })
  cast.says({ type: 'open' })
  cast.says({ type: 'title', answer: 'opening' })
  cast.says(report)
  await settle()
  expect(film).toEqual({ stopped: true, gone: true })
  expect(accepted).toHaveLength(1)
  cast.reconnect()
  expect(cast.last('hello')).toEqual({ type: 'hello', resume: token })
  expect(asked).toHaveLength(1)
  expect(cast.device.messages.filter((m) => m.type === 'title')).toHaveLength(1)
})

it('returns with only the last accepted viewing token after replacement', async () => {
  const cast = fakeCast()
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  await sender.connect()
  const { link } = sender.connection
  link.control(link.state().tvs![0]!.id)
  cast.says({ type: 'open' })
  const replace = async (film: string) => {
    link.send({ type: 'title', film, replace: true })
    await settle()
    return cast.last('title')?.resume
  }
  const first = await replace(report.film)
  cast.says({ type: 'title', answer: 'opening' })
  const refused = await replace('tt9000102')
  expect(refused).not.toBe(first)
  cast.says({ type: 'title', answer: 'declined', launchFailed: true })
  cast.reconnect()
  expect(cast.last('hello')?.resume).toBe(first)
  const next = await replace('tt9000103')
  expect(next).not.toBe(first)
  cast.says({ type: 'title', answer: 'opening' })
  cast.reconnect()
  expect(cast.last('hello')?.resume).toBe(next)
})

it.each(['opening', 'declined'] as const)(
  'reconciles a lost replacement answer (%s) before ending the grant',
  async (answer) => {
    const cast = fakeCast()
    const sender = castLink(viewer, cast.context, () => undefined)
    onTestFinished(sender.connection.watch())
    await sender.connect()
    const { link } = sender.connection
    link.control(link.state().tvs![0]!.id)
    cast.says({ type: 'open' })
    link.send({ type: 'title', film: report.film })
    await settle()
    const first = cast.last('title')?.resume
    cast.says({ type: 'title', answer: 'opening' })
    link.send({ type: 'title', film: 'tt9000102', replace: true })
    await settle()
    const next = cast.last('title')?.resume
    expect(next).not.toBe(first)
    const late = cast.delayed()
    cast.reconnect()
    expect(cast.last('hello')).toEqual({
      type: 'hello',
      resume: first,
      pendingResume: next,
    })
    late({
      type: 'title',
      answer: answer === 'opening' ? 'declined' : 'opening',
    })
    cast.says({ type: 'open' })
    cast.says({ type: 'title', answer })
    cast.reconnect()
    const opened = answer === 'opening'
    expect(cast.last('hello')).toEqual({
      type: 'hello',
      resume: opened ? next : first,
    })
    expect(cast.device.messages.filter((m) => m.type === 'title')).toHaveLength(
      2,
    )
    cast.end()
    await settle()
    expect(asked.filter((body) => 'end' in body)).toEqual(
      opened ? [{ end: 'code-2' }] : [{ end: 'code-2' }, { end: 'code-1' }],
    )
  },
)

it('keeps an unconfirmed token private when the receiver has no stable label', async () => {
  const cast = fakeCast()
  cast.device.label = undefined
  const { hand } = player(cast)
  void hand.start()
  await settle()
  cast.says({ type: 'open' })
  cast.says({ type: 'idle' })
  await settle()
  expect(cast.last('title')?.resume).toBeDefined()
  cast.device.messages.length = 0
  cast.reconnect()
  expect(cast.device.messages).toEqual([])
})

it('does not give the return token to a different device with the same session ID', async () => {
  const cast = fakeCast()
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  await sender.connect()
  const { link } = sender.connection
  link.control(link.state().tvs![0]!.id)
  cast.says({ type: 'open' })
  link.send({ type: 'title', film: report.film })
  await settle()
  cast.says({ type: 'title', answer: 'opening' })
  cast.device.messages.length = 0
  cast.device.label = 'another'
  cast.reconnect()
  expect(cast.device.messages).toEqual([])
})

it('revokes a late code when the sender cancels but keeps watching (#5590)', async () => {
  const gives = slowCodes()
  const cast = fakeCast()
  const sender = castLink(viewer, cast.context, () => undefined)
  onTestFinished(sender.connection.watch())
  const film = { film: report.film, position: report.position }
  await sender.connect(() => film)
  sender.connection.link.send({ type: 'title', ...film })
  sender.gaveUp()
  gives(0, 'cancelled')
  await settle()
  expect(cast.last('title')).toBeUndefined()
  expect(asked.at(-1)).toEqual({ end: 'cancelled' })
})

const EARLY = {
  household: 'casa-do-bruno',
  film: 'tt9000101',
  early: { position: 754_000 },
}

it('asks for the code as the session starts, and sends the title with that one', async () => {
  const cast = fakeCast()
  const boot = Promise.withResolvers<void>()
  cast.device.boots = boot.promise
  const { hand, film } = player(cast)
  await settle()
  expect(asked).toEqual([])
  void hand.start()
  await settle()
  // She chooses, or the receiver starts: Chrome does not say, and the film
  // still plays here.
  expect(asked).toEqual([])
  expect(film.stopped).toBe(false)
  boot.resolve()
  await settle()
  expect(asked).toEqual([EARLY])
  cast.says({ type: 'idle' })
  await settle()
  expect(asked).toHaveLength(1)
  expect(cast.last('title')).toMatchObject({
    code: 'code-1',
    position: 60_000,
  })
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  cast.end()
  await settle()
  expect(asked.at(-1)).toEqual({ end: 'code-1' })
})

it('asks for no code when no session comes, or she closed it before', async () => {
  const failing = fakeCast()
  failing.device.refuses = 'session_error'
  await player(failing).hand.start()
  await settle()
  expect(asked).toEqual([])

  const cast = fakeCast()
  const boot = Promise.withResolvers<void>()
  cast.device.boots = boot.promise
  const { hand } = player(cast)
  void hand.start()
  await settle()
  hand.rest(true)
  boot.resolve()
  await settle()
  expect(asked).toEqual([])
})

it('another title, an old code or one the site refused is asked for again', async () => {
  const titled = async (cast: ReturnType<typeof fakeCast>) => {
    cast.says({ type: 'idle' })
    await settle()
    return cast.last('title')
  }
  const other = fakeCast()
  const went = player(other)
  const saved = Promise.withResolvers<number>()
  went.given.player.toTv.hold = () => saved.promise
  void went.hand.start()
  await settle()
  went.given.film = 'tt9000102'
  saved.resolve(60_000)
  await settle()
  expect(await titled(other)).toMatchObject({
    film: 'tt9000102',
    code: 'code-2',
  })
  // The first one was good for nothing else.
  expect(asked).toEqual([
    EARLY,
    { household: 'casa-do-bruno', film: 'tt9000102' },
    { end: 'code-1' },
  ])
  other.says({ type: 'title', controller: 'site', answer: 'opening' })

  asked = []
  const late = fakeCast()
  const slow = player(late)
  slow.given.player.toTv.hold = () =>
    new Promise((done) => setTimeout(() => done(60_000), 100_000))
  void slow.hand.start()
  await vi.advanceTimersByTimeAsync(100_000)
  expect(await titled(late)).toMatchObject({ code: 'code-2' })

  asked = []
  refuses = true
  const refused = fakeCast()
  const { hand, told } = player(refused)
  void hand.start()
  await settle()
  refuses = false
  expect(await titled(refused)).toMatchObject({ code: 'code-2' })
  expect(told).toEqual([])
})

/** Codes that the site gives only when the test says so. */
function slowCodes() {
  const codes: ((answer: Response) => void)[] = []
  vi.stubGlobal('fetch', (_: string, { body }: { body: string }) => {
    if (isStart(body)) return new Promise(() => undefined)
    asked.push(JSON.parse(body) as object)
    return new Promise<Response>((answer) => codes.push(answer))
  })
  return (nth: number, code: string) => codes[nth]!(Response.json({ code }))
}

it('the code asked for early replaces what is on only with her yes (#4921)', async () => {
  const cast = fakeCast()
  const { hand, seen } = player(cast)
  void hand.start()
  await settle()
  expect(asked).toEqual([EARLY])
  cast.says({ type: 'screen', at: 'player' })
  cast.says({ type: 'idle', loading: { film: 'tt9000102' } })
  await settle()
  expect(seen.at(-1)).toMatchObject({ step: 'ask' })
  expect(cast.last('title')).toBeUndefined()
  hand.answer(0)
  await settle()
  expect(cast.last('title')).toMatchObject({ code: 'code-1', replace: true })
  expect(asked).toHaveLength(1)

  // Another Chromecast, and she says no.
  asked = []
  const busy = fakeCast()
  const refused = player(busy)
  void refused.hand.start()
  await settle()
  busy.says({ type: 'screen', at: 'player' })
  busy.says({ type: 'idle', loading: { film: 'tt9000102' } })
  await settle()
  refused.hand.cancel()
  await settle()
  expect(busy.last('title')).toBeUndefined()
  expect(refused.film).toEqual({ stopped: false, gone: false })
  expect(asked).toEqual([EARLY, { end: 'code-1' }])
})

it('another title sent while the early code comes ends that code, which plays nothing', async () => {
  const gives = slowCodes()
  const cast = fakeCast()
  const through = castLink(viewer, cast.context, () => undefined)
  onTestFinished(through.connection.watch())
  const film = { film: 'tt9000101', position: 754_000 }
  await through.connect(() => film)
  expect(asked).toEqual([EARLY])
  const { link } = through.connection
  link.send({ type: 'title', ...film, replace: true })
  link.send({ type: 'title', film: 'tt9000102', replace: true })
  await settle()
  gives(1, 'second')
  await settle()
  gives(0, 'early')
  await settle()
  expect(
    cast.device.messages.filter(({ type }) => type === 'title'),
  ).toMatchObject([{ film: 'tt9000102', code: 'second' }])
  expect(asked.at(-1)).toEqual({ end: 'early' })
})

it('goes on on the Chromecast from the same place, with a code and nothing else of the person', async () => {
  const cast = fakeCast()
  // Chrome may not say that a device was chosen.
  cast.device.tells = false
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
    start: {
      id: expect.stringMatching(/^[\da-f]{32}$/),
      sent: expect.any(Number),
    },
  })
  expect(film.gone).toBe(false)
  cast.says({ type: 'title', controller: 'site', answer: 'opening' })
  expect(film.gone).toBe(true)
  expect(accepted[0]!.link.state().tv?.name).toBe('Chromecast da sala')
})

it('sends the chosen pair from the player as a single Cast title', async () => {
  const cast = fakeCast()
  const { hand } = player(cast, { title: 'O Farol', secondTitle: 'Toudai' })
  void hand.start()
  await settle()
  cast.says({ type: 'idle' })
  await settle()
  expect(cast.last('title')).toMatchObject({
    named: { title: 'O Farol · Toudai' },
  })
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

it('rejects a command from before reconnect even when the TV repeats the same sample', async () => {
  const { cast, link, now } = await playing()
  const before = now()
  cast.reconnect()
  cast.says(report)
  link.send({ type: 'pause', nonce: before.nonce })
  expect(cast.last('pause')).toBeUndefined()
  link.send({ type: 'pause', nonce: now().nonce })
  expect(cast.last('pause')).toEqual({
    type: 'pause',
    generation: 1,
    sample: 4,
  })
})

it('ignores an old end event and never controls a different session with the same name', async () => {
  const { cast, link, now, remote } = await playing()
  const original = cast.context.getCurrentSession()!
  cast.reconnect()
  cast.says({ ...report, sample: 5 })
  cast.lateEnd(original)
  const frame = now()
  cast.resume()
  remote.command(frame, 'pause')
  link.release()
  expect(cast.last('pause')).toBeUndefined()
  expect(cast.device.stopped).toBe(false)
  expect(asked).toHaveLength(1)
})

it('ends both grants once if the session ends before a replacement is confirmed', async () => {
  const { cast, link } = await playing()
  link.send({ type: 'replace', film: 'tt9000102' })
  await settle()
  expect(cast.last('title')).toMatchObject({ code: 'code-2', replace: true })
  const late = cast.delayed()
  cast.end()
  late({ type: 'title', answer: 'opening' })
  await settle()
  expect(asked.filter((body) => 'end' in body)).toEqual([
    { end: 'code-2' },
    { end: 'code-1' },
  ])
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
  const gives = slowCodes()
  link.send({ type: 'title', film: 'tt9000102', replace: true })
  link.send({ type: 'title', film: 'tt9000103', replace: true })
  gives(1, 'second')
  await settle()
  gives(0, 'first')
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
  failing.device.refuses = 'session_error'
  const failed = player(failing)
  await failed.hand.start()
  expect(failed.film.stopped).toBe(false)
  expect(failed.told).toEqual([
    'Não foi possível conectar ao Chromecast. Veja se ele está ligado e tente de novo.',
  ])

  const silent = fakeCast()
  configureCast(silent.context, '0A1B2C3D', true)
  const waits = player(silent)
  void waits.hand.start()
  await settle()
  expect(waits.film.stopped).toBe(true)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(waits.film).toEqual({ stopped: false, gone: false })
  expect(silent.device.stopped).toBe(true)
  expect(silent.device.options).toMatchObject({
    androidReceiverCompatible: false,
  })
})

it('returns control locally after a native launch failure and ignores its late acceptance', async () => {
  const cast = fakeCast()
  configureCast(cast.context, '0A1B2C3D', true)
  const { hand, film, accepted } = player(cast)
  void hand.start()
  await settle()
  cast.says({ type: 'open', accepts: ['quality'] })
  cast.says({ type: 'idle' })
  await settle()
  const late = cast.delayed()
  expect(cast.last('title')?.resume).toMatch(/^[a-f0-9]{32}$/)
  cast.says({ type: 'title', answer: 'declined', launchFailed: true })
  await settle()
  late({ type: 'title', answer: 'opening' })
  expect(accepted).toHaveLength(0)
  expect(film).toEqual({ stopped: false, gone: false })
  expect(cast.device.stopped).toBe(true)
  expect(cast.device.options).toMatchObject({
    androidReceiverCompatible: false,
  })
  expect(asked.filter((body) => 'end' in body)).toEqual([{ end: 'code-1' }])
})

it.each([
  ['living-room', 'another'],
  ['living-room', undefined],
  [undefined, 'living-room'],
  [undefined, undefined],
])(
  'refuses a Web retry without matching receiver IDs (%s to %s)',
  async (from, to) => {
    const cast = fakeCast()
    configureCast(cast.context, '0A1B2C3D', true)
    cast.device.label = from
    const first = player(cast)
    await first.hand.start()
    await vi.advanceTimersByTimeAsync(15_000)
    cast.device.label = to
    cast.device.messages.length = 0
    const retry = player(cast)
    await retry.hand.start()
    await settle()
    expect(retry.film.stopped).toBe(false)
    expect(cast.device.messages).toEqual([])
    expect(cast.context.getCurrentSession()).toBeNull()
  },
)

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
  failing.device.refuses = 'session_error'
  await player(failing).hand.start()
  const gaveUp = fakeCast()
  gaveUp.device.refuses = 'cancel'
  await player(gaveUp).hand.start()
  expect(told()).toEqual([
    ['cast_connect', { step: 'cast_connect', ago: 0, reason: 'session_error' }],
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
    ['cast_message', { step: 'cast_message', ago: 0, reason: 'session_error' }],
    ['cast_volume', { step: 'cast_volume', ago: 0, reason: 'timeout' }],
    ['refused_503', { step: 'cast_grant', ago: 0, status: 503 }],
  ])
  expect(JSON.stringify(send.mock.calls)).not.toContain('tt9000101')
})

it.each([
  ['ready', 503, 'ready_http'],
  ['grant', 403, 'grant_http'],
  ['motor', 422, 'motor_http'],
  ['motor', undefined, 'motor_invalid'],
  ['transport', undefined, 'ready_transport'],
  ['timeout', undefined, 'ready_timeout'],
] as const)(
  'reports the safe Motor failure %s %s',
  async (stage, status, reason) => {
    localStorage.setItem('finder-motor', '1')
    onTestFinished(() => localStorage.removeItem('finder-motor'))
    const { cast } = await playing()
    const send = vi.fn<Parameters<typeof receiveFailures>[0]['send']>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    vi.stubGlobal('fetch', async (input: string) => {
      if (stage === 'timeout') throw new DOMException('private', 'TimeoutError')
      if (stage === 'transport') throw new TypeError('private')
      const phase = String(input).endsWith('/filmes')
        ? 'ready'
        : String(input).endsWith('/cast')
          ? 'motor'
          : 'grant'
      if (phase === stage) return new Response('private', { status })
      return Response.json(
        phase === 'ready'
          ? { service: 'filmes-motor', ready: true, cast: true }
          : { ticket: 'private' },
      )
    })
    const id = 'a'.repeat(32)
    cast.says({ type: 'motor', id, media: 'b'.repeat(43) })
    await settle()
    expect(cast.last('motorReply')).toEqual({ type: 'motorReply', id })
    expect(send.mock.calls[0]?.[0].steps?.[0]).toEqual({
      step: stage === 'grant' ? 'cast_grant' : 'cast_message',
      ago: 0,
      reason,
      status,
    })
    expect(JSON.stringify(send.mock.calls)).not.toContain('private')
  },
)

it('ends an active Motor stream when the grant check does not affirm access', async () => {
  localStorage.setItem('finder-motor', '1')
  onTestFinished(() => localStorage.removeItem('finder-motor'))
  const { cast } = await playing()
  const send = vi.fn<Parameters<typeof receiveFailures>[0]['send']>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  let reading: AbortSignal | undefined
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (String(input).endsWith('/filmes'))
      return Response.json({ service: 'filmes-motor', ready: true, cast: true })
    if (String(input).endsWith('/cast')) {
      reading = init.signal!
      return new Response(new ReadableStream())
    }
    return Response.json({ ticket: 'private' })
  })
  cast.says({
    type: 'motor',
    id: 'a'.repeat(32),
    media: 'b'.repeat(43),
    track: '2',
    at: 0,
  })
  await settle()
  expect(reading?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(15000)
  expect(reading?.aborted).toBe(true)
  expect(send.mock.calls[0]?.[0].steps?.[0]).toMatchObject({
    step: 'cast_grant',
    reason: 'grant_invalid',
  })
})

it('opens the TV player panels only when Cast Connect offers them', async () => {
  const { cast, link } = await playing()
  expect(link.state().accepts).toEqual(['place', 'replace', 'lists'])
  cast.says({ type: 'open', accepts: ['settings', 'subtitles', 'quality'] })
  cast.says(report)
  expect(link.state().accepts).toContain('quality')
  expect(link.state().accepts).not.toContain('settings')
  link.send({ type: 'panel', name: 'quality', do: 'open' })
  expect(cast.last('panel')).toMatchObject({ name: 'quality', do: 'open' })
  const panel = {
    type: 'panel',
    name: 'quality',
    title: 'Qualidade',
    sample: 42,
    sections: [{ title: 'Qualidade', rows: [{ row: 0, label: '720p' }] }],
  } satisfies PanelFrame
  cast.says(panel)
  expect(link.state().panel).toEqual(panel)
  const closed = {
    type: 'panel',
    name: 'quality',
    closed: true,
  } satisfies PanelFrame
  cast.says(closed)
  expect(link.state().panel).toEqual(closed)
})
