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
  httpFailure,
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
  status?: number
  episode?: boolean
  from?: number
  tried?: number
  others?: boolean
}
const CASES: Case[] = [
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
  { error: 'file_restricted', status: 451, others: true },
  { error: 'age_rating' },
  { error: 'playback_off', status: 403 },
  { error: 'playback_terms', status: 403 },
  { error: 'something_new', status: 500 },
  { episode: true },
  { error: 'addon_throttled', status: 502 },
  { error: 'unauthorized', status: 401 },
  { error: 'locked', status: 403 },
  { error: 'busy', status: 429 },
  { error: 'unavailable', status: 503 },
  { error: 'invalid_request', status: 400 },
  { error: 'gateway_error', status: 502 },
  { error: 'http_error', status: 405 },
  { error: 'forbidden', status: 403 },
  { error: 'not_found', status: 404 },
  { error: 'app_error' },
  { error: 'network_timeout' },
  { error: 'network_offline' },
  { error: 'network_error' },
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
    switched: [0, 1, 2, 3].map((n) => ({
      skipped: n,
      note: switchedNote(n) ?? null,
    })),
    http: [400, 401, 403, 404, 405, 429, 451, 499, 500, 502, 504].map(
      (status) => ({
        status,
        code: httpFailure(status),
      }),
    ),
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

void test('The switch is said only when a source was skipped', () => {
  assert.equal(switchedNote(0), undefined)
  assert.equal(switchedNote(1), 'Trocamos de fonte: a anterior não abriu')
  assert.equal(switchedNote(2), 'Trocamos de fonte: 2 fontes não abriram')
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

void test('A throttled addon says so, offers another try and shows the code and status', () => {
  assert.deepEqual(resolverRecovery('addon_throttled', { status: 502 }), {
    kind: 'provider',
    message:
      'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
    actions: ['retry'],
    details: 'Detalhes: addon_throttled · HTTP 502',
  })
})

void test('A failure with no answer still names its cause in Detalhes', () => {
  assert.equal(resolverRecovery(undefined).details, 'Detalhes: unknown')
  assert.equal(resolverRecovery('network_timeout').kind, 'network')
  assert.equal(httpFailure(502), 'gateway_error')
  assert.equal(httpFailure(405), 'http_error')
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

void test('only a full 15 seconds without playback or buffer progress counts as a stall', () => {
  const check = stallWatch()
  assert.equal(check(0, 20, 25, true), false)
  assert.equal(check(14999, 20, 25, true), false)
  assert.equal(check(15000, 20, 26, true), false)
  assert.equal(check(30000, 20, 26, true), true)
  assert.equal(check(45500, 20, 26, false), false)
  assert.equal(check(70500, 21, 26, true), false)
})
