// A start with an early search against one without it (#4334), through the real login and resolver, on a clock that
// only moves when nothing else is left to run: never more than a second later, never an error in place of a film, and the same file.
import { isDeepStrictEqual } from 'node:util'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  type Asked,
  FILM,
  MARK,
  PLACE,
  stillChromecasts,
} from '../../test/chromecasts'
import { playId } from '../ui/tv-page/request'
import { hashOf, realDebrid } from '../../test/real-debrid'

const NAME = 'Filme 2021 Dublado H264 AAC mp4'
/** It names no language, and is read for it: that has its own limit. */
const UNSTATED = 'Film 2021 H264 AAC mp4'
const HUNG = 'hung'
/** How long each request takes, by its turn; the last stands for the ones after it. */
type Takes = (number | typeof HUNG)[]
type Case = {
  link?: Takes
  add?: Takes
  /** The service adds the torrent before its answer is lost. */
  lost?: true
  /** The link of the held file never comes, and those of the others do. */
  heldHangs?: true
  /** The account has the film. */
  held?: true | 'first'
  /** Delay of the higher listing and the lower quality available immediately. */
  addon?: number
  lower?: '720p' | '1080p'
  unstated?: true
  /** Only what the early search asked is slow. */
  onlyEarly?: true
  /** The debrid refuses what is asked from the one to the other, after the receiver asks. */
  outage?: [from: number, to: number]
  /** The first file is in another language, which only its tracks tell. */
  foreign?: true
  /** What a start without the early search takes. */
  without?: { ms: number; adds: number }
}
const CASES: Record<string, Case> = {
  'link in 2 s': { held: true, link: [2000] },
  'link in 3 s': { held: true, link: [3000] },
  'link in 6 s': { held: true, link: [6000] },
  'link in 10 s': { held: true, link: [10_000] },
  'link in 3 s, not in the account': { link: [3000] },
  'the only add-on in 2 s, not in the account': { addon: 2000 },
  'the only add-on in 2 s': { held: true, addon: 2000 },
  'the only add-on in 4 s': { held: true, addon: 4000 },
  'the only add-on in 6 s': { held: true, addon: 6000 },
  '720p at once, another add-on in 4 s': {
    held: true,
    lower: '720p',
    addon: 4000,
  },
  '720p at once, another add-on in 10 s': {
    held: true,
    lower: '720p',
    addon: 10_000,
  },
  '720p at once, another add-on in 6 s and the link in 8 s': {
    held: true,
    lower: '720p',
    addon: 6000,
    link: [8000],
    without: { ms: 14_000, adds: 0 },
  },
  '1080p at once, another add-on and the link in 10 s': {
    held: true,
    lower: '1080p',
    addon: 10_000,
    link: [10_000],
    without: { ms: 10_000, adds: 0 },
  },
  'the first add hangs': { add: [HUNG, 0] },
  'the first add hangs, no language named': { add: [HUNG, 0], unstated: true },
  'the answer to the first add is lost': { add: [HUNG, 0], lost: true },
  'the answer to the first add is lost, no language named': {
    add: [HUNG, 0],
    lost: true,
    unstated: true,
  },
  'the early link hangs': { held: true, link: [HUNG, 0], onlyEarly: true },
  // By the file, not by count: the early search would use up a hang that then meets another file.
  'the held file hangs, no language named': {
    held: 'first',
    heldHangs: true,
    unstated: true,
    // The parallel language search checks b and c, then releases both.
    // Once a times out (9 s + 100 ms grace), playing b adds it, with no pause (#5921).
    without: { ms: 9100, adds: 3 },
  },
  'every link hangs': { held: true, link: [HUNG] },
  // The receiver's own search begins in it, a second after it asks.
  'link in 4 s, an outage meanwhile': {
    held: true,
    link: [4000],
    outage: [800, 1300],
  },
  'every link hangs, an outage meanwhile': {
    held: true,
    link: [HUNG],
    outage: [800, 1300],
  },
}

/** No film comes in them without the early search either: no link comes at all. */
const NO_FILM = ['every link hangs', 'every link hangs, an outage meanwhile']

const turn = () => new Promise((next) => setImmediate(next))
beforeEach(() => {
  for (const level of ['log', 'info', 'warn'] as const)
    vi.spyOn(console, level).mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

/** What `work` gives, with the clock moved to its next timer each time all else is done. */
async function inTime<A>(work: Promise<A>) {
  let over = false
  const end = () => void (over = true)
  work.then(end, end)
  for (;;) {
    for (let turns = 0; turns < 30; turns++) await turn()
    if (over) return work
    vi.advanceTimersToNextTimer()
  }
}

type It = Awaited<ReturnType<typeof stillChromecasts>>
async function start(
  it: It,
  body: Asked,
  about: Case,
  boot: number,
  early: boolean,
) {
  await it.debrid()
  // The ones of this app, which another test's may not share.
  const { forgetAddonAnswers } = await import('../../server/sources')
  const { forgetKeyFailures } = await import('../../server/key-rests')
  const { closeFileTracks } = await import('../../server/file-tracks')
  const { closeCheckEntries } = await import('../../server/check-entries')
  forgetKeyFailures()
  // Nobody read the files before.
  closeFileTracks()
  // Each start has an account of its own, whose entries have the same ids.
  closeCheckEntries()
  const name = about.unstated ? UNSTATED : NAME
  const rd = realDebrid([
    ['a', { name, ...(about.foreign && { language: 'eng' }) }],
    ['b', { name, ...(about.foreign && { language: 'por' }) }],
    ['c', { name }],
  ])
  if (about.held)
    for (const letter of about.held === 'first' ? ['a'] : ['a', 'b', 'c'])
      rd.torrents.set(letter, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  forgetAddonAnswers()
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: Date.now(),
  })
  // The one of `realDebrid` skips the waits that this test is about.
  vi.stubGlobal('setTimeout', globalThis.setTimeout)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const late = new AbortController()
    setTimeout(() => late.abort(new DOMException('late', 'TimeoutError')), ms)
    return late.signal
  })
  const sent = { link: 0, add: 0 }
  let added = 0
  const answers = fetch
  const listing = (letter: string, quality: string) =>
    Response.json({
      streams: [
        {
          name: `Addon ${quality}`,
          title: `${NAME} ${quality}`,
          infoHash: hashOf(letter),
          fileIdx: 0,
          behaviorHints: { filename: `Film.${quality}.H264.AAC.mp4` },
        },
      ],
    })
  const after = async (
    takes: number | typeof HUNG,
    signal?: AbortSignal | null,
  ) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    signal?.addEventListener('abort', () => reject(signal.reason as Error))
    if (takes !== HUNG) setTimeout(resolve, takes)
    await promise
  }
  const none = () => Response.json({ streams: [] })
  const { addon } = about
  const addons: Record<
    string,
    (signal?: AbortSignal | null) => Promise<Response>
  > = {
    'brazuca.test': async (signal) => {
      if (addon === undefined) return none()
      await after(addon, signal)
      return listing('b', about.lower === '1080p' ? '2160p' : '1080p')
    },
  }
  if (addon !== undefined)
    addons['torrentio.test'] = async () =>
      about.lower ? listing('a', about.lower) : none()
  /** How long the debrid takes for this one, which counts. */
  const turnOf = (what: 'link' | 'add', body: RequestInit['body']) => {
    // It reads the form that the client sends as well as its text.
    const link = new URLSearchParams(body as string).get('link')
    // Only the held file is slow: others are opened beside it (#5012).
    if (about.held === 'first' && !link?.endsWith('/a1')) return undefined
    const turn = sent[what]++
    if (about.heldHangs && link?.includes('/a1')) return HUNG
    const takes = about.onlyEarly && !early ? undefined : about[what]
    return takes?.[Math.min(turn, takes.length - 1)]
  }
  const slow: Record<string, 'link' | 'add'> = {
    '/rest/1.0/unrestrict/link': 'link',
    '/rest/1.0/torrents/addMagnet': 'add',
  }
  let asked = Infinity
  const isOut = () => {
    const [from, to] = about.outage ?? [Infinity, Infinity]
    const since = Date.now() - asked
    return since >= from && since < to
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { host, pathname } = new URL(url)
    const lists = addons[host]
    if (lists) return lists(init.signal)
    if (isOut()) return new Response(null, { status: 503 })
    const what = slow[pathname]
    if (what === 'add') added++
    const takes = what && turnOf(what, init.body)
    if (takes === undefined) return answers(url, init)
    if (about.lost && takes === HUNG) await answers(url, init)
    await after(takes, init.signal)
    return answers(url, init)
  })
  const code = await inTime(it.chooses(early ? PLACE : undefined))
  await inTime(new Promise((ready) => setTimeout(ready, boot)))
  const tv = it.browser()
  const traded = await inTime(
    it.send(tv, 'receber', { code, film: FILM }, MARK),
  )
  const { play = playId() } = (await traded.json()) as { play?: string }
  asked = Date.now()
  const answer = await inTime(it.send(tv, 'resolver', { ...body, play }, MARK))
  const ms = Date.now() - asked
  const { url } = (await answer.json()) as { url?: string }
  return { status: answer.status, ms, adds: added, url }
}

type Start = Awaited<ReturnType<typeof start>>
/** Later by more than a second, an error in place of a film or of another error, another film file unless it is the `best`, or more adds for the same
 * end. */
const isWorse = (now: Start, today: Start, best?: string) =>
  now.ms > today.ms + 1000 ||
  (now.status !== 200 && now.status !== today.status) ||
  (today.status === 200 && now.url !== today.url && now.url !== best) ||
  (now.status === today.status && now.adds > today.adds)

test.each([1500, 2000, 12_000])(
  'a receiver that takes %i ms to start is at most a second later',
  async (boot) => {
    const it = await stillChromecasts(useFixture())
    const body = await it.asksFirst()
    // The first start of an app also reads what the others find kept.
    await start(it, body, { held: true }, boot, false)
    const worse: object[] = []
    // Two starts that never got as far as the debrid would compare as equal.
    const empty: object[] = []
    for (const [what, about] of Object.entries(CASES)) {
      const today = await start(it, body, about, boot, false)
      const { status, ms, adds } = today
      const { without = { ms, adds } } = about
      if (
        !NO_FILM.includes(what) &&
        !isDeepStrictEqual([status, { ms, adds }], [200, without])
      )
        empty.push({ what, today })
      const now = await start(it, body, about, boot, true)
      // The early search may have waited out the links that hang of the first.
      const best =
        about.held === 'first' ? 'https://cdn.example/a1.mkv' : undefined
      // An error on both sides would hide a simulation that breaks by itself.
      const broken = best !== undefined && today.status !== 200
      if (broken || isWorse(now, today, best)) worse.push({ what, today, now })
    }
    expect(empty).toEqual([])
    expect(worse).toEqual([])
  },
)

test('what the early search spends on files that name no language is not taken from the receiver', async () => {
  const it = await stillChromecasts(useFixture())
  const body = await it.asksFirst()
  // The account has the first, which is in another language: only who has time to read it goes on to the second. The
  // early search never gets its link, and has spent all the nine seconds of a play before the receiver asks.
  const about: Case = {
    held: 'first',
    link: [HUNG, HUNG, 0],
    onlyEarly: true,
    unstated: true,
    foreign: true,
  }
  const today = await start(it, body, about, 12_000, false)
  expect(today).toMatchObject({
    status: 200,
    url: 'https://cdn.example/b1.mkv',
  })
  const now = await start(it, body, about, 12_000, true)
  expect(now).toMatchObject({ status: 200, url: today.url })
})
