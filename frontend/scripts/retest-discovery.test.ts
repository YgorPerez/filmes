import { EventEmitter } from 'node:events'
import { expect, test } from 'vite-plus/test'
import { attach } from './retest-discovery'

function request(path = '/api/tv/resolver', list = false) {
  return {
    method: () => 'POST',
    url: () => 'https://private.example' + path + '?key=private',
    postData: () => JSON.stringify({ step: true, list, play: 'private' }),
    timing: () => ({ responseEnd: 123.4 }),
  }
}

function reply(req: ReturnType<typeof request>, header?: string, status = 200) {
  return {
    request: () => req,
    status: () => status,
    headers: () => ({
      cookie: 'private',
      ...(header === undefined ? {} : { 'finder-discovery': header }),
    }),
  }
}

test('a 404 retains only aggregate evidence and timing for the click', () => {
  const page = new EventEmitter()
  const capture = attach(page)
  capture.begin()
  const req = request()
  page.emit('request', req)
  page.emit(
    'response',
    reply(
      req,
      JSON.stringify({
        providers: [{ name: 'private' }],
        listed: 0,
        listMs: 120,
        id: 123,
        failed: 1,
      }),
      404,
    ),
  )
  page.emit('requestfinished', req)
  expect(capture.summary()).toEqual({
    attempts: [
      {
        step: true,
        list: false,
        status: 404,
        durationMs: 123.4,
        state: 'finished',
        counters: { listed: 0, listMs: 120, failed: 1 },
        gap: null,
      },
    ],
    gap: null,
  })
})

test('isolates clicks and preserves retries in request order despite duplicate and late events', () => {
  const page = new EventEmitter()
  const capture = attach(page)
  capture.begin()
  const old = request()
  page.emit('request', old)
  const snapshot = capture.summary()
  capture.begin()
  page.emit('request', old)
  page.emit('response', reply(old, '{"listed":99}'))
  page.emit('requestfinished', old)
  page.emit('request', request('/api/tv/other'))
  expect(capture.summary()).toEqual({ attempts: [], gap: 'no-request' })
  expect(snapshot.attempts[0]).toMatchObject({
    state: 'pending',
    gap: 'no-response',
  })

  const first = request('/api/casa/resolver', true)
  const retry = request('/api/casa/resolver', true)
  page.emit('request', first)
  page.emit('request', retry)
  page.emit('request', retry)
  page.emit('response', reply(retry, '{"opened":1}'))
  page.emit('response', reply(retry, '{"opened":2}'))
  page.emit('requestfinished', retry)
  page.emit('requestfailed', { ...first })
  page.emit('requestfailed', first)
  page.emit('requestfinished', first)
  expect(capture.summary().attempts).toMatchObject([
    { list: true, state: 'failed', status: null, gap: 'request-failed' },
    { list: true, state: 'finished', counters: { opened: 1 }, gap: null },
  ])
  capture.detach()
  for (const event of [
    'request',
    'response',
    'requestfinished',
    'requestfailed',
  ])
    expect(page.listenerCount(event)).toBe(0)
})

test.each([
  [undefined, 'missing-header', {}],
  ['private', 'invalid-header', {}],
  ['[]', 'invalid-header', {}],
  ['{"providers":[{"name":"private"}]}', 'invalid-header', {}],
  [
    '{"listed":4,"failed":"private","openMs":86400001,"tried":-1}',
    'invalid-header',
    { listed: 4 },
  ],
] as const)(
  'reports missing or unusable discovery evidence (%#)',
  (header, gap, counters) => {
    const page = new EventEmitter()
    const capture = attach(page)
    capture.begin()
    const req = request()
    page.emit('request', req)
    page.emit('response', reply(req, header))
    page.emit('requestfinished', req)
    const result = capture.summary()
    expect(result.gap).toBe(gap)
    expect(result.attempts[0]?.counters).toEqual(counters)
    expect(JSON.stringify(result)).not.toContain('private')
  },
)

test('keeps only bounded provider evaluation counts on the corresponding step', () => {
  const page = new EventEmitter()
  const capture = attach(page)
  const step = request()
  const list = request('/api/tv/resolver', true)
  page.emit('request', step)
  page.emit('request', list)
  const evaluation = { round: 1, asked: 0, attempted: 0, audio: 16 }
  page.emit('response', reply(list, '{"listed":17}'))
  page.emit(
    'response',
    reply(
      step,
      JSON.stringify({
        listed: 17,
        providers: [
          {
            slot: 1,
            variant: 'canonical',
            name: 'private',
            eligible: 1,
            evaluation: { ...evaluation, url: 'private', hash: 42 },
          },
          { slot: 2, variant: 'private', evaluation: { round: 1 } },
          {
            slot: 3,
            variant: 'mapped',
            evaluation: { round: 2, attempted: -1 },
          },
        ],
      }),
    ),
  )
  const { attempts, gap } = capture.summary()
  expect(gap).toBe('invalid-header')
  expect(attempts[0]?.evaluations).toEqual([
    { slot: 1, variant: 'canonical', eligible: 1, ...evaluation },
  ])
  expect(attempts[1]?.evaluations).toBeUndefined()
  expect(JSON.stringify(attempts)).not.toContain('private')
})
