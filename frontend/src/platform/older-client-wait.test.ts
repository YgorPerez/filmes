import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import { forgetPreparations, LIMITS } from '../../server/preparation'
import { debridCasa, type Answer } from '../../test/debrid-casa'
import type { Preparation } from '../../test/preparation'
import { hashOf } from '../../test/real-debrid'
import { refusedBy } from '../../test/torbox'

// The players from before the wait (#4669), as an app that is installed or a tab
// that is open still has them: what each one sends, and what it does with each
// answer, are those of `web-player.ts`, `ViewingActivity.kt` and
// `tv-page/viewing.ts` at 1991436a0. None of them says `waits` or `pressed`.

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const PT = 'https://cdn.example/b/film/0'
const EN = 'https://cdn.example/a/film/0'

type Send = (body: object) => Promise<Answer>
type End = { url?: string; error?: string }

/** What the web and the app send with every request of a play. */
const COMMON = {
  audio: 'pt-BR',
  maxResolution: 2160,
  pickedQuality: false,
  sources: true,
  play: 'older-player',
  blocked: [],
}
const VIDEO = { video: ['H.264'], audio: [], skipUnplayable: true }

/** Where a play in steps is: the next number, how many files the last answer
 * left, and why it ends once none is. */
const begins = () => ({ from: 0, remaining: Infinity, reason: 'no_source' })
type Place = ReturnType<typeof begins>
type Step = NonNullable<Answer['advance']>
/** The place after `step`, which is of a file that both leave out by now. */
const goesOn = (at: Place, { next, remaining = 0, reason }: Step): Place => ({
  from: next!,
  remaining: Math.min(at.remaining - 1, remaining),
  reason:
    reason === 'preparing' || at.reason === 'no_source' ? reason : at.reason,
})

/** The site takes no step without a file or a count. */
const isWhole = ({ fileId, remaining }: Step) =>
  Boolean(fileId) && Number.isSafeInteger(remaining)

/** `resolve` of the web player. */
async function web(send: Send): Promise<End> {
  const failedFiles: string[] = []
  const leavesOut = (ids: string[]) => {
    for (const id of ids) if (!failedFiles.includes(id)) failedFiles.push(id)
  }
  let at = begins()
  let links: unknown[] = []
  for (;;) {
    const answer = await send({
      ...COMMON,
      from: at.from,
      browser: true,
      independent: true,
      check: true,
      capabilities: VIDEO,
      failedFiles,
      step: true,
      links,
      preparingOnly: at.reason === 'preparing' || undefined,
    })
    leavesOut(Object.keys(answer.failures ?? {}))
    const { advance } = answer
    if (!advance) return ends(answer, failedFiles)
    if (failedFiles.includes(advance.fileId) || !isWhole(advance))
      return { error: 'no_source' }
    leavesOut([advance.fileId])
    links = advance.links ?? links
    at = goesOn(at, advance)
    if (at.remaining <= 0) return { error: at.reason }
  }
}
/** An answer with no step: a failure, or a file. Neither player takes one that it
 * left out. */
function ends({ error, fileId, url }: Answer, out: readonly string[]): End {
  if (error) return { error }
  return out.includes(fileId!) ? { error: 'no_source' } : { url }
}

/** Where the app is in its files. It asks for her language alone until that runs
 * out, and then for any (#2607). */
function appPlace() {
  let at = begins()
  let requestedAudio: string | undefined = 'pt-BR'
  /** Whether her language ran out now: then any other has its turn. */
  const ranOut = () => {
    const had = requestedAudio !== undefined
    requestedAudio = undefined
    return had
  }
  return {
    asks: () => ({ from: at.from, requestedAudio }),
    ranOut() {
      const had = ranOut()
      if (had) at = { ...at, remaining: Infinity }
      return had
    },
    /** Why it ends, when no file is left to ask for. */
    after(advance: Step) {
      const { from } = at
      at = goesOn(at, advance)
      if (at.remaining > 0) return undefined
      // The next language begins from where this one ended.
      at = { ...at, from }
      return this.ranOut() ? undefined : { error: at.reason }
    },
  }
}

/** `resolve` of the app, with no torrent engine. */
async function app(send: Send): Promise<End> {
  const failed = new Set<string>()
  const preparing = new Set<string>()
  const place = appPlace()
  const sends = (failedFiles: string[]) =>
    send({
      ...COMMON,
      ...place.asks(),
      failedFiles,
      step: true,
      preparingOnly: (!failed.size && preparing.size > 0) || undefined,
      links: [],
      capabilities: VIDEO,
      context: { device: 'phone', network: 'wifi' },
    })
  const step = async (): Promise<End | undefined> => {
    const excluded = [...failed, ...preparing]
    const { failures = {}, ...answer } = await sends(excluded)
    for (const id of Object.keys(failures)) failed.add(id)
    if (answer.advance) return goes(answer.advance, excluded)
    if (answer.error === 'no_source' && place.ranOut()) return undefined
    return ends(answer, excluded)
  }
  const goes = (advance: Step, excluded: string[]) => {
    const { fileId = '' } = advance
    if (['', ...excluded].includes(fileId)) return { error: 'no_source' }
    ;(advance.reason === 'preparing' ? preparing : failed).add(fileId)
    return place.after(advance)
  }
  for (;;) {
    const end = await step()
    if (end) return end
  }
}

/** `_ready` of a TV's page and of the Cast receiver, which have no steps: they ask
 * again every 10 seconds, 12 times. */
async function tv(send: Send): Promise<End> {
  for (let asked = 0; ; asked++) {
    const answer = await send({
      audio: 'pt-BR',
      maxResolution: 2160,
      browser: true,
      from: 0,
      failedFiles: [],
      sources: true,
      capabilities: { ...VIDEO, nativeContainers: ['mp4', 'mkv'] },
    })
    if (answer.error !== 'preparing' || asked >= 12) return answer
    vi.setSystemTime(Date.now() + 10_000)
  }
}
const CLIENTS = [
  ['the web', web],
  ['the app', app],
  ['a TV page or Cast', tv],
] as const

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  forgetPreparations()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation(() => {})
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeCheckEntries()
  })
})

/** Portuguese to download and English ready. Before each request the download is
 * at the next of `steps`, and then stays at the last. */
async function casa(fixture: Fixture, steps: Preparation[]) {
  const { box, device } = await debridCasa(
    fixture,
    ['torbox'],
    [
      ['a', { cached: true, name: 'Film English 1080p', filename: 'a.mp4' }],
      ['b', { name: 'Filme Dublado 1080p', filename: 'b.mp4' }],
    ],
    `older-${made}`,
  )
  // The pause of the server passes at once, and the clock with it.
  const clock = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 10_000) return clock(then, ms)
    vi.setSystemTime(Date.now() + ms)
    return setImmediate(then)
  })
  let asked = 0
  const answers: Answer[] = []
  const send: Send = async (body) => {
    if (asked > 1000) throw new Error('it asks for ever')
    const step = steps[Math.min(asked++, steps.length - 1)]!
    // The first request is what starts the download.
    if (asked > 1) box.prepares('b', step)
    const answer = await device(body)
    answers.push(answer)
    return answer
  }
  const began = Date.now()
  return { box, send, answers, ms: () => Date.now() - began }
}

test.each(CLIENTS)(
  '%s waits, asks again, and plays the file in her language once it is there',
  async (_, play) => {
    const { box, send, answers } = await casa(useFixture(), [
      'queued',
      'queued',
      10,
      60,
      'ready',
    ])
    expect(await play(send)).toMatchObject({ url: PT })
    expect(box.fetched).toEqual(['b'])
    // English was never offered.
    expect(answers.filter(({ url }) => url === EN)).toEqual([])
  },
)

test.each(CLIENTS.slice(0, 2))(
  '%s waits for an hour that moves',
  async (_, play) => {
    const steps = Array.from({ length: 360 }, (_, i) => (i % 100) + 0.5)
    const { send, ms } = await casa(useFixture(), [...steps, 'ready'])
    expect(await play(send)).toMatchObject({ url: PT })
    expect(ms()).toBeGreaterThan(59 * 60_000)
  },
)

test.each(CLIENTS)(
  '%s has the next one once the download is given up on, or does not move',
  async (_, play) => {
    const refused = await casa(useFixture(), ['queued', 'refused'])
    expect(await play(refused.send)).toMatchObject({ url: EN })
  },
)

test.each([
  ['the web', web, { url: EN }],
  ['the app', app, { url: EN }],
  // It stops asking before the 3 minutes are over, and says so.
  ['a TV page or Cast', tv, { error: 'preparing' }],
] as const)('a download that stops: %s', async (_, play, end) => {
  const { send, ms } = await casa(useFixture(), [40, 'stopped'])
  expect(await play(send)).toMatchObject(end)
  expect(ms()).toBeLessThanOrEqual(LIMITS.stoppedMs + 30_000)
})

test.each(CLIENTS)(
  'when nobody can tell, %s ends with the reason, and not in another language',
  async (_, play) => {
    const steps: Preparation[] = [40]
    const { box, send, ms } = await casa(useFixture(), steps)
    // The first look has to see it, to be a wait at all.
    let looks = 0
    box.hooks.set('torrents/myitem', () =>
      looks++ ? refusedBy(503, 'DATABASE_ERROR')() : undefined,
    )
    expect(await play(send)).toMatchObject({ error: 'preparing' })
    expect(ms()).toBeLessThanOrEqual(LIMITS.unknownMs + 30_000)
    // "Tentar novamente" asks again, for the same download.
    box.hooks.clear()
    steps.push('ready')
    expect(await play(send)).toMatchObject({ url: PT })
    expect(box.fetched).toEqual(['b'])
  },
)

test('a file named once as being prepared would be refused for good: older players are told another name', async () => {
  const { send } = await casa(useFixture(), [10])
  const { advance } = await send({
    ...COMMON,
    from: 0,
    step: true,
    failedFiles: [],
  })
  expect(advance).toMatchObject({ reason: 'preparing', next: 0 })
  expect(advance!.fileId).not.toBe(idOf('b'))
})
