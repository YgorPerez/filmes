import { beforeEach, expect, test, vi } from 'vite-plus/test'
import { inMkv } from '../test/direct-http'
import { firstAnswering, forgetDirectLinks } from './direct-probe'
import { playbackFile } from './playback-file'

// Which link plays, and how long it takes, when none of a list says its language
// (#6078). Every mix runs on the same false clock, side by side.

type Outcome =
  /** It opens, and its tracks have her language. */
  | 'answers'
  /** It opens, and its tracks do not come in time. */
  | 'tracks late'
  | 'link late'
  | 'dead'
  /** It answers after that many milliseconds. */
  | `after ${number}`
const OUTCOMES: Outcome[] = ['answers', 'tracks late', 'link late', 'dead']

/** A list like the one of the report: only the server can tell the language. */
const HEIGHTS = [1080, 1080, 1080, 1080, 720, 480]
/** The most a play waited for these six links, all of them silent. */
const MOST_MS = 7000

type Listed = Parameters<typeof firstAnswering>[0][number]
type Asked = Parameters<typeof firstAnswering>[1]

// A public address, so no name is looked up.
const HOST = 'https://93.184.215.14'
const spoken = inMkv('por')
let infos: string[]
let asked: string[]

beforeEach(() => {
  forgetDirectLinks()
  infos = []
  asked = []
  vi.useFakeTimers({
    toFake: [
      'Date',
      'performance',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  })
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), ms)
    return stop.signal
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation((...line: unknown[]) => {
    infos.push(line.join(' '))
  })
  vi.stubGlobal('fetch', (input: string | URL, init: RequestInit) =>
    answer(new URL(input), init),
  )
  return () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

const silence = ({ signal }: RequestInit) =>
  new Promise<Response>((_, reject) =>
    signal!.addEventListener('abort', () => reject(signal!.reason as Error)),
  )

async function answer({ pathname }: URL, init: RequestInit) {
  const [, name, outcome] = pathname.split('/')
  const head = init.method === 'HEAD'
  if (head) asked.push(name!)
  if (outcome === 'dead') return new Response(null, { status: 404 })
  if (outcome === 'link-late') return silence(init)
  const wait = Number(/^after-(\d+)$/.exec(outcome!)?.[1] ?? 0)
  if (head && wait) await new Promise((resolve) => setTimeout(resolve, wait))
  const headers = { 'content-type': 'video/x-matroska' }
  if (head) return new Response(null, { headers })
  if (outcome === 'tracks-late') return silence(init)
  return new Response(spoken, {
    status: 206,
    headers: {
      ...headers,
      'content-range': `bytes 0-${spoken.length - 1}/${spoken.length}`,
    },
  })
}

const listOf = (
  outcomes: readonly Outcome[],
  name = 'one',
  heights: readonly number[] = HEIGHTS,
) =>
  outcomes.map(
    (outcome, i) =>
      ({
        hash: `${name}-${i}`,
        resolution: heights[i],
        audio: [] as string[],
        unstatedAudio: true,
        filename: 'file.mkv',
        direct: {
          url: `${HOST}/${name}-${i}/${outcome.replace(' ', '-')}/file.mkv`,
          showsAddon: () => false,
        },
      }) as unknown as Listed,
  )

/** What plays of `files`, by its place, and when. */
async function plays(files: readonly Listed[], more: Partial<Asked> = {}) {
  const began = Date.now()
  const { file, link } = await firstAnswering(files, {
    language: 'pt-BR',
    ...more,
  } as Asked)
  return { place: link ? files.indexOf(file!) : -1, ms: Date.now() - began }
}

async function played(files: readonly Listed[], more?: Partial<Asked>) {
  const playing = plays(files, more)
  await vi.advanceTimersByTimeAsync(60_000)
  return playing
}

const mixes = Array.from(
  { length: OUTCOMES.length ** HEIGHTS.length },
  (_, n) => HEIGHTS.map((_height, i) => OUTCOMES[Math.floor(n / 4 ** i) % 4]!),
)

/** The best picture that opens: of its files, one that proves the language, or
 * else the first one that nobody could read. */
function bestOf(mix: readonly Outcome[]) {
  const opens = mix.findIndex(
    (one) => one === 'answers' || one === 'tracks late',
  )
  if (opens < 0) return -1
  const proven = mix.findIndex(
    (one, i) => one === 'answers' && HEIGHTS[i] === HEIGHTS[opens],
  )
  return proven < 0 ? opens : proven
}

test('no mix of six silent listings ends below a better file that would have played, nor takes longer than its limit (#6078)', async () => {
  expect(mixes).toHaveLength(4096)
  const playing = Promise.all(
    mixes.map((mix, n) => plays(listOf(mix, String(n)))),
  )
  await vi.advanceTimersByTimeAsync(60_000)
  const all = await playing
  const wrong = all.flatMap(({ place }, n) =>
    place === bestOf(mixes[n]!) ? [] : [{ mix: mixes[n], place }],
  )
  expect(wrong).toEqual([])
  expect(Math.max(...all.map(({ ms }) => ms))).toBeLessThanOrEqual(MOST_MS)
  // The first or the second answers in time: nothing is waited for beyond it.
  const early = all.filter((_, n) => mixes[n]![0] === 'answers')
  expect(Math.max(...early.map(({ ms }) => ms))).toBe(0)
  const second = all.filter(
    (_, n) => mixes[n]![0] !== 'answers' && mixes[n]![1] === 'answers',
  )
  // Half a second alone, and the time that a better one has to come after it.
  expect(Math.max(...second.map(({ ms }) => ms))).toBeLessThanOrEqual(1250)
})

const late3: Outcome[] = ['tracks late', 'link late', 'tracks late']

test('the fourth 1080p plays after three late ones (#6078)', async () => {
  const mix: Outcome[] = [...late3, 'answers', 'answers', 'answers']
  expect(await played(listOf(mix))).toMatchObject({ place: 3 })
})

test('the log says that a link was set aside unasked, and not which (#6078)', async () => {
  // The fifth names her language: the fourth leaves it the place, and plays
  // once that one is dead.
  const mix: Outcome[] = [...late3, 'answers', 'dead', 'answers']
  const files = listOf(mix, 'told', [1080, 1080, 1080, 1080, 1080, 480])
  Object.assign(files[4]!, { audio: ['pt-BR'], unstatedAudio: undefined })
  expect(await played(files)).toMatchObject({ place: 3 })
  expect(infos).toContain(
    'Finder resolver direct set aside unasked enough tried',
  )
  expect(infos.filter((line) => /told-|https?:|file\.mkv/.test(line))).toEqual(
    [],
  )
})

test('the best of the last files at one height plays, and not the last one unproven (#6078)', async () => {
  const heights = [1080, 1080, 1080, 1080, 1080]
  const mix: Outcome[] = ['dead', 'dead', 'dead', 'answers', 'tracks late']
  expect(await played(listOf(mix, 'even', heights))).toMatchObject({ place: 3 })
})

test('a late 1080p plays before a 480p whose listing names her language, and after a 1080p that does (#6078)', async () => {
  for (const [height, place] of [
    [480, 0],
    [1080, 1],
  ] as const) {
    const files = listOf(['tracks late', 'answers'], `at${height}`, [
      1080,
      height,
    ])
    Object.assign(files[1]!, { audio: ['pt-BR'], unstatedAudio: undefined })
    expect(await played(files)).toMatchObject({ place })
  }
})

test('where only proof will do, the better ones have their turn and a late one waits for the lower that proves (#6078)', async () => {
  const last: Outcome[] = [...late3, 'dead', 'dead', 'answers']
  const fourth: Outcome[] = [...late3, 'answers', 'dead', 'answers']
  const rules: [string, Partial<Asked>][] = [
    ['only', { onlyAudio: true }],
    ['original', { verifyOriginal: true, requestedAudio: 'pt-BR' }],
    ['picked', { requestedAudio: 'pt-BR' }],
  ]
  for (const [name, rule] of rules) {
    const fallen = await played(listOf(last, `${name}-last`), rule)
    const kept = await played(listOf(fourth, `${name}-fourth`), rule)
    expect({ name, fallen: fallen.place, kept: kept.place }).toEqual({
      name,
      fallen: 5,
      kept: 3,
    })
  }
})

test('a remembered quality is the best one: its links have their turn before the others, higher ones too (#6078)', async () => {
  const heights = [720, 720, 720, 720, 1080, 480]
  const mix: Outcome[] = [...late3, 'answers', 'answers', 'answers']
  expect(
    await played(listOf(mix, 'kept', heights), { exactQuality: 720 }),
  ).toMatchObject({ place: 3 })
})

test('one play asks for at most nine links that name no language, over all its requests (#6078)', async () => {
  const heights = [...Array.from({ length: 12 }, () => 1080), 480]
  const dead = heights.map((): Outcome => 'dead')
  for (const name of ['first', 'second', 'third'])
    await played(listOf(dead, name, heights), { play: 'p'.repeat(16) })
  expect(asked).toHaveLength(9)
})

test('a better link has 0.75 s to come once one of its height proved the language, and all its time beside a lower one (#6078)', async () => {
  const cases: [Outcome, number, number][] = [
    ['after 1200', 1080, 0],
    ['after 1300', 1080, 1],
    ['after 2400', 720, 0],
  ]
  for (const [first, height, place] of cases) {
    const name = `${first.replace(' ', '-')}-${height}`
    const files = listOf([first, 'answers'], name, [1080, height])
    expect({ first, ...(await played(files)) }).toMatchObject({ first, place })
  }
})

test('the last file she watched keeps all its time: nothing passes it (#2705, #6078)', async () => {
  const files = listOf(['after 2400', 'answers'], 'watched')
  const preferredFile = playbackFile(files[0]!)
  expect(await played(files, { preferredFile })).toMatchObject({ place: 0 })
})

test('no more than four links are asked for at once (#5009, #6078)', async () => {
  const mix = HEIGHTS.map((): Outcome => 'link late')
  const playing = plays(listOf(mix, 'silent'))
  await vi.advanceTimersByTimeAsync(2400)
  expect(asked).toHaveLength(4)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await playing).toMatchObject({ place: -1 })
  expect(asked).toHaveLength(6)
})
