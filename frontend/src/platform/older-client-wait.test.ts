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

/** `resolve` of the web player. */
async function web(send: Send): Promise<End> {
  const failedFiles: string[] = []
  let [from, remaining, reason] = [0, Infinity, 'no_source']
  let links: unknown[] = []
  for (;;) {
    const answer = await send({
      ...COMMON,
      from,
      browser: true,
      independent: true,
      check: true,
      capabilities: VIDEO,
      failedFiles,
      step: true,
      links,
      preparingOnly: reason === 'preparing' || undefined,
    })
    for (const id of Object.keys(answer.failures ?? {}))
      if (!failedFiles.includes(id)) failedFiles.push(id)
    if (answer.error) return { error: answer.error }
    const { advance, fileId } = answer
    if (!advance) {
      // It takes no file that it left out.
      return failedFiles.includes(fileId!)
        ? { error: 'no_source' }
        : { url: answer.url }
    }
    if (
      !advance.fileId ||
      failedFiles.includes(advance.fileId) ||
      !Number.isSafeInteger(advance.remaining)
    )
      return { error: 'no_source' }
    failedFiles.push(advance.fileId)
    links = advance.links ?? links
    if (advance.reason === 'preparing' || reason === 'no_source')
      reason = advance.reason
    remaining = Math.min(remaining - 1, advance.remaining!)
    if (remaining <= 0) return { error: reason }
    from = advance.next!
  }
}

/** `resolve` of the app, with no torrent engine. It asks for her language alone
 * until that runs out, and then for any (#2607). */
async function app(send: Send): Promise<End> {
  const failed = new Set<string>()
  const preparing = new Set<string>()
  let [from, remaining, reason] = [0, Infinity, 'no_source']
  let requestedAudio: string | undefined = 'pt-BR'
  for (;;) {
    const excluded = [...failed, ...preparing]
    const answer = await send({
      ...COMMON,
      from,
      failedFiles: excluded,
      step: true,
      preparingOnly: (!failed.size && preparing.size > 0) || undefined,
      links: [],
      requestedAudio,
      capabilities: VIDEO,
      context: { device: 'phone', network: 'wifi' },
    })
    for (const id of Object.keys(answer.failures ?? {})) failed.add(id)
    const ranOut = () => {
      if (requestedAudio === undefined) return false
      requestedAudio = undefined
      remaining = Infinity
      return true
    }
    const { advance } = answer
    if (advance) {
      if (!advance.fileId || excluded.includes(advance.fileId))
        return { error: 'no_source' }
      remaining = Math.min(remaining - 1, advance.remaining ?? 0)
      if (advance.reason === 'preparing') preparing.add(advance.fileId)
      else failed.add(advance.fileId)
      if (advance.reason === 'preparing') reason = 'preparing'
      if (remaining > 0) from = advance.next!
      else if (!ranOut()) return { error: reason }
      continue
    }
    if (answer.error) {
      if (answer.error === 'no_source' && ranOut()) continue
      return { error: answer.error }
    }
    return excluded.includes(answer.fileId!)
      ? { error: 'no_source' }
      : { url: answer.url }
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
