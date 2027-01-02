import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  attemptNote,
  languageNote,
  languageOfferLabels,
  missedNote,
  OTHER_LANGUAGE,
  stallWatch,
  recentStops,
  httpFailure,
  NAMED_FAILURES,
  unnamedFailure,
  RESOLVER_TIMEOUT_MS,
  POSITION_FAILURE,
  RECOVERY_LABELS,
  resolverRecovery,
  switchedNote,
} from './playback-recovery.ts'

// The cases the Android player reads too (PlaybackRecoveryTest.kt): what each
// says must be the same on both. UPDATE_GOLDEN=1 writes the file again.
type Case = {
  error?: string
  episode?: boolean
  from?: number
  tried?: number
  others?: boolean
  onlyHers?: boolean
}
const CASES: Case[] = [
  { error: 'camera_only' },
  { error: 'camera_only', episode: true, onlyHers: true },
  { error: 'camera_only', tried: 1 },
  { error: 'no_source' },
  { error: 'no_source', episode: true },
  { error: 'no_source', from: 2 },
  { error: 'no_source', from: 2, others: true },
  { error: 'no_source', tried: 1 },
  { error: 'no_source', tried: 3, others: true },
  { error: 'no_source', tried: 2, episode: true },
  { error: 'preparing' },
  { error: 'preparing', others: true },
  { error: 'provider_unavailable', others: true },
  { error: 'addon_unavailable' },
  { error: 'provider_denied' },
  { error: 'invalid_key' },
  { error: 'file_restricted', others: true },
  { error: 'age_rating' },
  { error: 'playback_off' },
  { error: 'playback_terms' },
  { error: 'something_new' },
  { episode: true },
  { error: 'no_source', onlyHers: true },
  { error: 'no_source', onlyHers: true, episode: true, others: true },
  { error: 'addon_throttled' },
  { error: 'unauthorized' },
  { error: 'locked' },
  { error: 'busy' },
  { error: 'unavailable' },
  { error: 'invalid_request' },
  { error: 'gateway_error' },
  { error: 'http_error' },
  { error: 'forbidden' },
  { error: 'not_found' },
  { error: 'app_error' },
  { error: 'network_timeout' },
  { error: 'network_offline' },
  { error: 'network_error' },
]

/** Answers with no reason in the body, and what their header says. */
const HEADERS: [number, string | null][] = [
  [502, 'provider_unavailable'],
  [502, 'addon_unavailable'],
  [502, 'addon_throttled'],
  [502, 'provider_denied'],
  [502, 'invalid_key'],
  [502, null],
  [502, 'other'],
  [502, 'file_restricted'],
  [503, 'provider_unavailable'],
  [451, null],
  [404, 'invalid_key'],
]

const golden = new URL('./playback-recovery-golden.json', import.meta.url)

function current() {
  return {
    about:
      'What a failed play says and offers, from packages/finder/playback-recovery.ts; the Android player says the same (PlaybackRecoveryTest.kt).',
    attempt: attemptNote(3),
    language: {
      looking: languageNote('de', 3, 15),
      last: languageNote('de', 15, 15),
      untouched: languageNote('de', 0, 6),
      oneDiscarded: languageNote('de', 1, 6),
      single: languageNote('de', 0, 1),
      missed: missedNote('de', 'en'),
      missedUnnamed: missedNote('de'),
      other: OTHER_LANGUAGE,
      offer: languageOfferLabels('de'),
    },
    resolverTimeoutMs: RESOLVER_TIMEOUT_MS,
    labels: RECOVERY_LABELS,
    position: POSITION_FAILURE,
    switched: [false, true].flatMap((stopped) =>
      [0, 1, 2, 3].map((unopened) => ({
        unopened,
        stopped,
        note: switchedNote({ unopened, stopped }) ?? null,
      })),
    ),
    http: [400, 401, 403, 404, 405, 429, 451, 499, 500, 502, 504].map(
      (status) => ({
        status,
        code: httpFailure(status),
      }),
    ),
    named: HEADERS.map(([status, named]) => ({
      status,
      named,
      code: unnamedFailure(status, named),
    })),
    cases: CASES.map(({ error, ...context }) => ({
      error: error ?? null,
      ...context,
      ...resolverRecovery(error, context),
    })),
  }
}

void test('Both players say the same of a failed play', () => {
  const now = current()
  if (process.env.UPDATE_GOLDEN)
    writeFileSync(golden, JSON.stringify(now, null, 2) + '\n')
  assert.deepEqual(now, JSON.parse(readFileSync(golden, 'utf8')))
})

void test('A bad file gives way to the next source; an outage or a refused account waits for her', () => {
  assert.equal(resolverRecovery('no_source', { tried: 2 }).kind, 'file')
  assert.deepEqual(
    resolverRecovery('provider_unavailable', { others: true }).actions,
    ['retry'],
  )
  assert.deepEqual(resolverRecovery('invalid_key').actions, ['casa'])
})

void test('The switch says whether the last source stopped, and how many did not open', () => {
  const note = (unopened: number, stopped = false) =>
    switchedNote({ unopened, stopped })
  assert.equal(note(0), undefined)
  assert.equal(note(1), 'Trocamos de fonte: a anterior não abriu')
  assert.equal(note(2), 'Trocamos de fonte: 2 fontes não abriram')
  assert.equal(note(0, true), 'Trocamos de fonte: a anterior parou de carregar')
  assert.equal(
    note(1, true),
    'Trocamos de fonte: a anterior parou de carregar e outra não abriu',
  )
  assert.equal(
    note(2, true),
    'Trocamos de fonte: a anterior parou de carregar e outras 2 não abriram',
  )
})

void test('A profile mismatch offers playback settings before another attempt', () => {
  assert.deepEqual(resolverRecovery('no_source').actions, ['settings', 'retry'])
  assert.deepEqual(resolverRecovery('no_source', { episode: true }).actions, [
    'settings',
    'retry',
  ])
  assert.deepEqual(resolverRecovery('no_source', { others: true }).actions, [
    'sources',
  ])
  assert.deepEqual(resolverRecovery('age_rating').actions, [])
})

void test('A throttled addon says so, offers another try and shows no code', () => {
  assert.deepEqual(resolverRecovery('addon_throttled'), {
    kind: 'provider',
    message:
      'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
    actions: ['retry'],
  })
})

void test('A failure with no answer still has its kind', () => {
  assert.equal(resolverRecovery('network_timeout').kind, 'network')
  assert.equal(httpFailure(502), 'gateway_error')
  assert.equal(httpFailure(405), 'http_error')
})

void test('Only the header of a 502 names a provider, never its status (#4671)', () => {
  assert.equal(unnamedFailure(502, 'addon_throttled'), 'addon_throttled')
  assert.equal(unnamedFailure(502), 'gateway_error')
  assert.equal(unnamedFailure(502, 'file_restricted'), 'gateway_error')
  assert.equal(unnamedFailure(503, 'provider_unavailable'), 'gateway_error')
  assert.equal(unnamedFailure(451, null), 'file_restricted')
  // Both players are held to each reason the server names.
  assert.deepEqual(
    HEADERS.flatMap(([status, named]) =>
      named && unnamedFailure(status, named) === named ? named : [],
    ),
    NAMED_FAILURES,
  )
})

void test('A Casa without playback says who can free it, and no code (#3373)', () => {
  assert.deepEqual(resolverRecovery('playback_off'), {
    kind: 'playback',
    message:
      'A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar.',
    actions: [],
  })
})

void test('Every code the server or a host names has its own cause and a next step', () => {
  const generic = resolverRecovery(undefined).message
  for (const code of [
    'forbidden',
    'not_found',
    'http_error',
    'app_error',
    'unauthorized',
  ]) {
    const { message, actions } = resolverRecovery(code)
    assert.notEqual(message, generic, code)
    assert.notDeepEqual(actions, [], code)
  }
  assert.deepEqual(resolverRecovery('unauthorized').actions, ['signin'])
  assert.equal(RECOVERY_LABELS.signin, 'Entrar de novo')
})

void test('An answer without a code is named by its status', () => {
  assert.equal(httpFailure(401), 'unauthorized')
  assert.equal(httpFailure(403), 'forbidden')
  assert.equal(httpFailure(404), 'not_found')
  assert.equal(httpFailure(429), 'busy')
})

// Synthetic spacing with the count, total and longest wait observed in #5550.
void test('short waits trigger at eight real seconds regardless of sampling phase', () => {
  for (const offset of [1, 249, 499]) {
    const probes: number[] = []
    let now = 0
    const sample = recentStops(() => {
      probes.push(now)
      return true
    })
    let tick = offset
    let total = 0
    function until(end: number, waiting: boolean) {
      while (tick < end) {
        now = tick
        sample(now, waiting, false)
        tick += 500
      }
      now = end
      sample(now, end < 600_000 && !waiting, false, true)
    }
    sample(0, false, false)
    for (let i = 0; i < 100; i++) {
      const start = i * 6000 + 1000
      const duration = i === 99 ? 4451 : i === 98 ? 1722 : 1698
      until(start, false)
      until(start + duration, true)
      total += duration
    }
    until(600_000, false)
    assert.equal(total, 172_577)
    assert.equal(probes.length, 1)
    assert.ok(probes[0]! >= 26_208 && probes[0]! <= 26_698)
  }
})

void test('healthy playback rearms rescue without counting suspended time or old waits', () => {
  let probes = 0
  const sample = recentStops(() => {
    probes++
    return true
  })
  let now = 0
  function run(ms: number, waiting: boolean) {
    sample(now, waiting, false, true)
    for (let left = ms; left > 0; left -= 500) {
      now += 500
      sample(now, waiting, false)
    }
  }
  run(600_000, false)
  run(7500, true)
  now += 60_000
  run(5000, true)
  run(500, false)
  run(7500, true)
  assert.equal(probes, 0)
  run(500, true)
  assert.equal(probes, 1)
  run(31_000, false)
  run(8000, true)
  assert.equal(probes, 2)
})

void test('eight seconds waiting in thirty asks for one preview while normal recovery stays armed', () => {
  const probes: number[] = []
  let now = 0
  const check = stallWatch(
    recentStops(() => {
      probes.push(now)
      return true
    }),
  )
  let at = 5
  for (; now <= 12_000; now += 500) {
    const waiting = now % 3000 >= 1000
    if (!waiting) at += 0.5
    assert.equal(check(now, at, at, waiting), false)
  }
  assert.deepEqual(probes, [11_500])
  assert.equal(check(27_000, at, at, true), true)
  assert.deepEqual(probes, [11_500])
})

void test('a continuous freeze probes at eight seconds and retries at fifteen without a winner', () => {
  let probes = 0
  const check = stallWatch(
    recentStops(() => {
      probes++
      return true
    }),
  )
  check(0, 5, 5, false)
  for (let now = 500; now < 15_000; now += 500) {
    assert.equal(check(now, 5, 5, true), false)
    assert.equal(probes, now < 8000 ? 0 : 1)
  }
  assert.equal(check(15_000, 5, 5, true), true)
})

void test('stops that never cease are asked about again only once another turn is due (#6252)', () => {
  const probes: number[] = []
  const spans: number[] = []
  let due = false
  let now = 0
  const sample = recentStops(
    () => {
      probes.push(now)
      return true
    },
    (span) => {
      spans.push(span)
      return due && span < 15_000 ? Infinity : 3000
    },
    () => due,
  )
  // A second stopped in every four.
  const run = (until: number) => {
    for (; now <= until; now += 500) sample(now, now % 4000 < 1000, false)
  }
  run(60_000)
  assert.equal(probes.length, 1)
  assert.ok(spans[0]! <= 1000)
  due = true
  run(64_500)
  assert.ok(probes.length > 1)
  assert.ok(Math.max(...spans) <= 30_000)
})

void test('stops that find no way to begin leave the preview for the next ones (#5304)', () => {
  let probes = 0
  let busy = true
  const check = stallWatch(
    recentStops(() => {
      probes++
      return !busy
    }),
  )
  let now = 0
  check(now, 5, 5, false)
  for (now = 500; now <= 9000; now += 500) check(now, 5, 5, true)
  assert.ok(probes > 0)
  busy = false
  probes = 0
  check(now, 5, 5, false, 0, true)
  for (const end = now + 14_000; now < end; now += 500)
    check(now, 5, 5, now > end - 13_500)
  assert.equal(probes, 1)
})

void test('startup, a seek, a pause and old jitter do not accumulate into a switch', () => {
  const check = stallWatch(recentStops(() => assert.fail('unexpected preview')))
  for (let now = 0; now <= 9000; now += 500) check(now, 0, 0, true)
  for (const start of [10_000, 20_000, 30_000, 70_000]) {
    check(start, 5, 5, false)
    for (let ms = 500; ms <= 7000; ms += 500) check(start + ms, 5, 5, true)
    if (start === 10_000) check(18_000, 8, 8, true, 0, true)
    if (start === 20_000) check(28_000, 5, 5, false, 0, false, true)
  }
})

void test('only a full 15 seconds without playback or buffer progress counts as a stall', () => {
  const check = stallWatch()
  assert.equal(check(0, 20, 25, true), false)
  assert.equal(check(14999, 20, 25, true), false)
  assert.equal(check(15000, 20, 26, true), false)
  assert.equal(check(30000, 20, 26, true), true)
  assert.equal(check(45500, 20, 26, false), false)
  assert.equal(check(70500, 21, 26, true), false)
})

void test('a torrent whose bytes still arrive has up to 40 seconds, and 15 from the last ones', () => {
  const going = stallWatch()
  assert.equal(going(0, 20, 25, true, 0), false)
  assert.equal(going(39_999, 20, 25, true, 39_000), false)
  assert.equal(going(40_000, 20, 25, true, 40_000), true)
  const dried = stallWatch()
  assert.equal(dried(0, 20, 25, true, 0), false)
  assert.equal(dried(24_999, 20, 25, true, 10_000), false)
  assert.equal(dried(25_000, 20, 25, true, 10_000), true)
})

void test('a seek gets 25 seconds of grace before counting as a stall, then returns to 15 seconds (#4155)', () => {
  const check = stallWatch()
  assert.equal(check(0, 770, 800, false), false)
  // User seeks back to 240s; waiting with empty buffer at the new position.
  assert.equal(check(1_000, 240, 0, true, 0, true), false)
  assert.equal(check(16_700, 240, 0, true), false)
  assert.equal(check(25_999, 240, 0, true), false)
  assert.equal(check(26_000, 240, 0, true), true)
  // After the stall resets, normal 15s quiet window applies again.
  assert.equal(check(40_999, 240, 0, true), false)
  assert.equal(check(41_000, 240, 0, true), true)
})

void test('post-seek grace clears as soon as playback resumes or the buffer grows (#4155)', () => {
  const check = stallWatch()
  assert.equal(check(0, 240, 0, true, 0, true), false)
  // Buffer advances at 5s -> grace clears, normal 15s window starts from 5s.
  assert.equal(check(5_000, 240, 10, true), false)
  assert.equal(check(19_999, 240, 10, true), false)
  assert.equal(check(20_000, 240, 10, true), true)
})
