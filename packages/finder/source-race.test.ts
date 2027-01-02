import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { raceSources, type Timers } from './source-race.ts'

/** A clock that moves only when the test says. */
function fakeClock() {
  let now = 0
  let id = 0
  const due = new Map<number, { at: number; run: () => void }>()
  const timers: Timers = {
    setTimeout(run, ms) {
      due.set(++id, { at: now + ms, run })
      return id
    },
    clearTimeout(handle) {
      due.delete(handle as number)
    },
  }
  async function advance(ms: number) {
    const until = now + ms
    while (true) {
      const next = [...due].sort(([, a], [, b]) => a.at - b.at)[0]
      if (!next || next[1].at > until) break
      due.delete(next[0])
      now = next[1].at
      next[1].run()
      await settle()
    }
    now = until
    await settle()
  }
  return { timers, advance, now: () => now }
}

const settle = () => new Promise<void>((done) => setImmediate(done))

type Candidate = { name: string; language: string }
const de = (name: string): Candidate => ({ name, language: 'de' })

/** Candidates whose preparation the test answers by hand. */
function preparing(candidates: Candidate[]) {
  const started: string[] = []
  const aborted: string[] = []
  type Answer = { resolve: (v: string) => void; reject: (e: unknown) => void }
  const answers = new Map<string, Answer>()
  const prepare = (c: Candidate, signal: AbortSignal) => {
    started.push(c.name)
    signal.addEventListener('abort', () => aborted.push(c.name))
    return new Promise<string>((resolve, reject) => {
      answers.set(c.name, { resolve, reject })
    })
  }
  const ready = async (name: string) => {
    answers.get(name)!.resolve('url:' + name)
    await settle()
  }
  const fail = async (name: string, error: unknown = new Error('dead')) => {
    answers.get(name)!.reject(error)
    await settle()
  }
  return { candidates, prepare, started, aborted, ready, fail }
}

/** A and C have the 1080p that a play needs; B, D and E do not. */
const heightOf = ({ name }: Candidate) =>
  name.startsWith('UHD') ? 2160 : /^(HD|A|C)/.test(name) ? 1080 : 720

function race(
  sources: ReturnType<typeof preparing>,
  clock: ReturnType<typeof fakeClock>,
  more: Partial<Parameters<typeof raceSources<Candidate, string>>[0]> = {},
) {
  let winner: string | undefined
  let at: number | undefined
  let error: unknown
  const done = raceSources<Candidate, string>({
    candidates: sources.candidates,
    prepare: sources.prepare,
    height: heightOf,
    hers: (c) => c.language === 'de',
    timers: clock.timers,
    ...more,
  }).then(
    (won) => {
      winner = won.value
      at = clock.now()
    },
    (failure: unknown) => {
      error = failure
      at = clock.now()
    },
  )
  return {
    done,
    result: () => ({ winner, at, error }),
  }
}

void test('a ready 1080p starts at once while a better 4K still prepares, and its late answer changes nothing', async () => {
  const clock = fakeClock()
  const sources = preparing(['UHD', 'HD'].map(de))
  const play = race(sources, clock)
  await settle()
  await clock.advance(700)
  await sources.ready('HD')
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:HD',
    at: 700,
    error: undefined,
  })
  assert.deepEqual(sources.aborted, ['UHD'])
  await sources.ready('UHD')
  assert.equal(play.result().winner, 'url:HD')
})

void test('a ready 720p still gives a better one its five seconds', async () => {
  const clock = fakeClock()
  const sources = preparing(['HD', 'SD'].map(de))
  const play = race(sources, clock)
  await settle()
  await sources.ready('SD')
  await clock.advance(4999)
  assert.equal(play.result().winner, undefined)
  await clock.advance(1)
  assert.equal(play.result().winner, 'url:SD')
})

void test('a ready 720p of a film does not wait for a 1080p ranked below it', async () => {
  const clock = fakeClock()
  const sources = preparing(['SD', 'HD'].map(de))
  const play = race(sources, clock)
  await settle()
  await sources.ready('SD')
  assert.equal(play.result().winner, 'url:SD')
  assert.equal(play.result().at, 0)
})

void test('a ready 1080p in another language still waits for a better one in hers', async () => {
  for (const episode of [undefined, true]) {
    const clock = fakeClock()
    const sources = preparing([de('UHD'), { name: 'HD', language: 'en' }])
    const play = race(sources, clock, {
      episode: episode ? { elapsed: clock.now } : undefined,
    })
    await settle()
    // One in another language has no place of its own beside hers.
    if (episode) await clock.advance(3000)
    await sources.ready('HD')
    await clock.advance(4900)
    assert.equal(play.result().winner, undefined)
    await sources.fail('UHD')
    await play.done
    assert.equal(play.result().winner, 'url:HD')
  }
})

void test('an episode prepares a 1080p beside the 4K and starts it at once', async () => {
  const clock = fakeClock()
  const sources = preparing(['UHD', 'UHD2', 'HD'].map(de))
  await clock.advance(1000)
  const play = race(sources, clock, {
    episode: { elapsed: clock.now },
  })
  // No slot waits behind a 4K that says nothing.
  assert.deepEqual(sources.started, ['UHD', 'HD'])
  await clock.advance(400)
  await sources.ready('HD')
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:HD',
    at: 1400,
    error: undefined,
  })
  assert.deepEqual(sources.aborted, ['UHD'])
})

void test('an episode below 1080p still waits for the 4K until eight seconds from the tap', async () => {
  const clock = fakeClock()
  const sources = preparing(['SD', 'UHD', 'UHD2'].map(de))
  await clock.advance(1000)
  const play = race(sources, clock, {
    episode: { elapsed: clock.now },
  })
  assert.deepEqual(sources.started, ['UHD'])
  await clock.advance(1999)
  assert.equal(sources.started.length, 1)
  await clock.advance(1)
  assert.deepEqual(sources.started, ['UHD', 'UHD2'])
  await sources.fail('UHD2')
  await sources.ready('SD')
  await clock.advance(4999)
  assert.equal(play.result().winner, undefined)
  await clock.advance(1)
  assert.equal(play.result().winner, 'url:SD')
  assert.deepEqual(sources.aborted, ['UHD'])
})

void test('three alternatives prepare at once, and a failed one is replaced by the next', async () => {
  const clock = fakeClock()
  const sources = preparing(['A', 'B', 'C', 'D', 'E'].map(de))
  const play = race(sources, clock)
  await settle()
  assert.deepEqual(sources.started, ['A', 'B', 'C'])
  await sources.fail('A')
  assert.deepEqual(sources.started, ['A', 'B', 'C', 'D'])
  await sources.ready('C')
  await play.done
  assert.deepEqual(play.result(), { winner: 'url:C', at: 0, error: undefined })
  // The ones still preparing are cancelled.
  assert.deepEqual(sources.aborted, ['B', 'D'])
})

void test('the better source ready first starts at once', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  const play = race(sources, clock)
  await settle()
  await sources.ready('A')
  await play.done
  assert.equal(play.result().winner, 'url:A')
  assert.deepEqual(sources.aborted, ['B'])
})

void test('a ready source below 1080p waits for one that has it at most five seconds', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  const told: string[] = []
  const play = race(sources, clock, { waiting: (c) => told.push(c.name) })
  await settle()
  await clock.advance(1000)
  await sources.ready('B')
  assert.deepEqual(told, ['B'])
  await clock.advance(4999)
  assert.equal(play.result().winner, undefined)
  await clock.advance(1)
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:B',
    at: 6000,
    error: undefined,
  })
  assert.deepEqual(sources.aborted, ['A'])
  // Its late answer changes nothing.
  await sources.ready('A')
  assert.equal(play.result().winner, 'url:B')
})

void test('the better source answering within the five seconds wins', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  const play = race(sources, clock)
  await settle()
  await sources.ready('B')
  await clock.advance(3000)
  await sources.ready('A')
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:A',
    at: 3000,
    error: undefined,
  })
  assert.deepEqual(sources.aborted, ['B'])
})

void test('the better source failing starts the ready one sooner', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B'), de('D'), de('E')])
  const play = race(sources, clock)
  await settle()
  await sources.ready('B')
  await clock.advance(1200)
  await sources.fail('A')
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:B',
    at: 1200,
    error: undefined,
  })
  // B was ready: nothing else had to start.
  assert.deepEqual(sources.started, ['A', 'B', 'D'])
})

void test('a better source in another language is never cut short by the five seconds', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), { name: 'B', language: 'en' }])
  const play = race(sources, clock)
  await settle()
  await sources.ready('B')
  await clock.advance(20_000)
  assert.equal(play.result().winner, undefined)
  await sources.fail('A')
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:B',
    at: 20_000,
    error: undefined,
  })
})

void test('a provider-wide failure stops every attempt', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B'), de('C'), de('D')])
  const account = new Error('invalid_key')
  const failures: string[] = []
  const play = race(sources, clock, {
    fatal: (error) => error === account,
    failed: (c) => failures.push(c.name),
  })
  await settle()
  await sources.fail('A', account)
  await play.done
  assert.equal(play.result().error, account)
  assert.deepEqual(sources.started, ['A', 'B', 'C'])
  assert.deepEqual(sources.aborted, ['B', 'C'])
  assert.deepEqual(failures, [])
})

void test('when every source fails, the race says which and why', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  const failures: string[] = []
  const play = race(sources, clock, { failed: (c) => failures.push(c.name) })
  await settle()
  await sources.fail('B')
  await sources.fail('A')
  await play.done
  const { error } = play.result()
  assert.ok(error instanceof Error && error.message === 'exhausted')
  assert.deepEqual(failures, ['B', 'A'])
})

void test('cancelling the play cancels what is preparing and ignores later answers', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  const stop = new AbortController()
  const play = race(sources, clock, { signal: stop.signal })
  await settle()
  await sources.ready('B')
  stop.abort()
  await play.done
  assert.ok(play.result().error)
  assert.deepEqual(sources.aborted.sort(), ['A', 'B'])
  await clock.advance(10_000)
  await sources.ready('A')
  assert.equal(play.result().winner, undefined)
})

void test('one that turns up late takes the next place, and what is preparing goes on', async () => {
  const clock = fakeClock()
  const sources = preparing([de('A'), de('B')])
  let join!: (late: readonly Candidate[]) => void
  const play = race(sources, clock, { atOnce: 2, joinable: (j) => (join = j) })
  join([de('C'), de('D')])
  await settle()
  assert.deepEqual(sources.started, ['A', 'B'])
  await sources.fail('A')
  assert.deepEqual(sources.started, ['A', 'B', 'C'])
  await sources.fail('B')
  // The first two failed: the race is not over while a late one is left.
  assert.deepEqual(play.result(), {
    winner: undefined,
    at: undefined,
    error: undefined,
  })
  await sources.ready('D')
  // C ranks before it, and is waited for as any better one.
  await clock.advance(5000)
  await play.done
  assert.deepEqual(play.result(), {
    winner: 'url:D',
    at: 5000,
    error: undefined,
  })
  assert.deepEqual(sources.aborted, ['C'])
  // Too late now: nothing starts.
  join([de('E')])
  assert.deepEqual(sources.started, ['A', 'B', 'C', 'D'])
})

void test('where no file is known for hers, a film waits for the one ranked above as before', async () => {
  for (const names of [
    ['A', 'C'],
    ['UHD', 'HD'],
  ]) {
    const clock = fakeClock()
    const sources = preparing(names.map(de))
    const play = race(sources, clock, { hers: () => false })
    await clock.advance(1000)
    await sources.ready(names[1]!)
    await clock.advance(4999)
    assert.equal(play.result().winner, undefined)
    await sources.ready(names[0]!)
    assert.equal(play.result().winner, 'url:' + names[0])
  }
})

void test('an episode asks for a 720p in hers before a 1080p in another language', async () => {
  const clock = fakeClock()
  const sources = preparing([de('SD'), { name: 'HD', language: 'en' }])
  const play = race(sources, clock, { episode: { elapsed: clock.now } })
  assert.deepEqual(sources.started, ['SD'])
  await clock.advance(3000)
  assert.deepEqual(sources.started, ['SD', 'HD'])
  await sources.ready('HD')
  await clock.advance(1000)
  assert.equal(play.result().winner, undefined)
  await sources.ready('SD')
  assert.equal(play.result().winner, 'url:SD')
})

void test('an episode plays another language once eight seconds went by without hers', async () => {
  const clock = fakeClock()
  const sources = preparing([de('SD'), { name: 'HD', language: 'en' }])
  const play = race(sources, clock, { episode: { elapsed: clock.now } })
  await clock.advance(3000)
  await sources.ready('HD')
  await clock.advance(4999)
  assert.equal(play.result().winner, undefined)
  await clock.advance(1)
  assert.equal(play.result().winner, 'url:HD')
})

type Drawn = { language: string; height: number; opens: number }

/** What started before the rule of #6248, with each file opening `opens` ms
 * after it was asked for. */
function startedBefore(files: Drawn[], isEpisode: boolean) {
  const asked = files.map(() => -1)
  const isUhd = (i: number) => files[i]!.height === 2160
  const all = files.map((_, i) => i)
  if (!isEpisode) all.slice(0, 3).forEach((i) => (asked[i] = 0))
  let graceFrom = Infinity
  for (let now = 0; now <= 60_000; now += 100) {
    if (isEpisode)
      for (let n = all.filter((i) => asked[i]! >= 0).length; ; n++) {
        const idle = all.filter((i) => asked[i]! < 0)
        if (!idle.length || n >= (now < 3000 ? 1 : 2)) break
        asked[idle.find(isUhd) ?? idle[0]!] = now
      }
    const isReady = (i: number) =>
      asked[i]! >= 0 && now - asked[i]! >= files[i]!.opens
    const ready = all.find(isReady)
    if (ready === undefined) continue
    if (isEpisode) {
      const uhd = all.find((i) => isReady(i) && isUhd(i))
      if (uhd !== undefined) return uhd
      if (now >= 8000 || !all.some(isUhd)) return ready
      continue
    }
    graceFrom = Math.min(graceFrom, now)
    const isHers = (i: number) => files[i]!.language === 'ja'
    const isHeld = all.some(
      (i) =>
        i < ready &&
        asked[i]! >= 0 &&
        (now - graceFrom < 5000 || isHers(i) !== isHers(ready)),
    )
    if (!isHeld) return ready
  }
  throw new Error('nothing started')
}

/** What starts now, in the same lists. */
async function startedNow(
  files: Drawn[],
  isEpisode: boolean,
  hers: (file: Drawn) => boolean,
) {
  const clock = fakeClock()
  let won = -1
  let at = Infinity
  void raceSources<Drawn, null>({
    candidates: files,
    height: (file) => file.height,
    hers,
    episode: isEpisode ? { elapsed: clock.now } : undefined,
    timers: clock.timers,
    prepare: ({ opens }) =>
      new Promise((resolve) => {
        clock.timers.setTimeout(() => resolve(null), opens)
      }),
  }).then(({ candidate }) => {
    won = files.indexOf(candidate)
    at = clock.now()
  })
  await settle()
  await clock.advance(60_000)
  return { won, at }
}

/** Lists of two or three files, in any language, height and opening order. */
function drawn(seed: number): Drawn[] {
  let state = seed * 2654435761
  const one = <V>(values: readonly V[]) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 1) >>> 0
    return values[(state >>> 8) % values.length]!
  }
  return Array.from({ length: one([2, 3]) }, () => ({
    language: one(['ja', 'en', 'unstated']),
    height: one([720, 1080, 2160]),
    opens: one([500, 1000, 1500, 2000, 4000, 7000, 9000, 20_000]),
  }))
}

const isHers = ({ language }: Drawn) => language === 'ja'

void test('in any drawn list, hers is never lost to another language for what starts sooner', async () => {
  let gained = 0
  for (let seed = 1; seed <= 1500; seed++)
    for (const isEpisode of [false, true]) {
      const files = drawn(seed)
      const before = startedBefore(files, isEpisode)
      const { won, at } = await startedNow(files, isEpisode, isHers)
      const told = JSON.stringify({ isEpisode, files, before, won })
      // At eight seconds an episode goes on with what is ready.
      const isLate = isEpisode && at >= 8000
      if (isHers(files[before]!)) assert.ok(isHers(files[won]!) || isLate, told)
      else gained += Number(isHers(files[won]!))
    }
  assert.ok(gained > 0)
})

void test('in any drawn list where nobody knows which is hers, no file ranked below the one of before starts', async () => {
  for (let seed = 1; seed <= 1500; seed++)
    for (const isEpisode of [false, true]) {
      const files = drawn(seed).map((file) => ({ ...file, language: 'en' }))
      const before = startedBefore(files, isEpisode)
      const { won, at } = await startedNow(files, isEpisode, () => false)
      const told = JSON.stringify({ isEpisode, files, before, won })
      if (!isEpisode) assert.equal(won, before, told)
      // At eight seconds an episode goes on with what is ready.
      else assert.ok(won <= before || at >= 8000, told)
    }
})
