import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { probeLink, suppliedLink, suppliedReport } from './supplied-media.ts'

const link = 'https://media.example/d/SIGNED-TOKEN/Episodio.mp4?sig=abc'

/** A server that answers every request with `reply`, and the requests. */
function serving(reply: () => Response) {
  const asked: { url: string; init?: RequestInit }[] = []
  const fetcher = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    asked.push({
      url: input instanceof Request ? input.url : input.toString(),
      init,
    })
    return reply()
  }) as typeof fetch
  return { fetcher, asked }
}

const signal = new AbortController().signal

void test('only an https link without credentials is accepted', () => {
  assert.equal(suppliedLink('  ' + link + ' ')?.href, link)
  assert.equal(suppliedLink('http://media.example/a.mp4'), undefined)
  assert.equal(suppliedLink('https://user:pass@media.example/a.mp4'), undefined)
  assert.equal(suppliedLink('magnet:?xt=urn:btih:abc'), undefined)
  assert.equal(suppliedLink('não é link'), undefined)
})

void test('a partial answer means readable bytes and seekable ranges, asked from this device only', async () => {
  const { fetcher, asked } = serving(
    () =>
      new Response('ab', {
        status: 206,
        headers: { 'content-range': 'bytes 0-1/1000' },
      }),
  )
  assert.deepEqual(await probeLink(new URL(link), signal, fetcher), {
    readable: true,
    seekable: true,
  })
  assert.equal(asked.length, 1)
  const init = asked[0].init
  assert.equal(new Headers(init?.headers).get('range'), 'bytes=0-1')
  assert.equal(init?.credentials, 'omit')
  assert.equal(init?.referrerPolicy, 'no-referrer')
})

void test('a whole answer to a range request is readable but not seekable', async () => {
  const { fetcher } = serving(() => new Response('whole file', { status: 200 }))
  assert.deepEqual(await probeLink(new URL(link), signal, fetcher), {
    readable: true,
    seekable: false,
  })
})

void test('a refused read is CORS, a refusal is denied and a missing file expired', async () => {
  const cors = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  assert.deepEqual(await probeLink(new URL(link), signal, cors), {
    readable: false,
    seekable: false,
    problem: 'unreadable',
  })
  for (const [status, problem] of [
    [401, 'denied'],
    [403, 'denied'],
    [404, 'expired'],
    [410, 'expired'],
    [500, 'unreachable'],
  ] as const) {
    const { fetcher } = serving(() => new Response(null, { status }))
    assert.deepEqual(await probeLink(new URL(link), signal, fetcher), {
      readable: false,
      seekable: false,
      problem,
    })
  }
})

void test('cancelling the probe stops it', async () => {
  const stop = new AbortController()
  stop.abort()
  const { fetcher, asked } = serving(() => new Response('ab', { status: 206 }))
  await assert.rejects(probeLink(new URL(link), stop.signal, fetcher))
  assert.equal(asked.length, 0)
})

void test('each outcome explains itself in Portuguese without the link', () => {
  const reports = [
    suppliedReport({
      kind: 'link',
      opened: true,
      readable: true,
      seekable: true,
    }),
    suppliedReport({
      kind: 'link',
      opened: true,
      readable: false,
      seekable: false,
      problem: 'unreadable',
    }),
    suppliedReport({
      kind: 'link',
      opened: true,
      readable: true,
      seekable: false,
    }),
    suppliedReport({
      kind: 'link',
      opened: false,
      readable: false,
      seekable: false,
      problem: 'denied',
    }),
    suppliedReport({
      kind: 'link',
      opened: false,
      readable: false,
      seekable: false,
      problem: 'expired',
    }),
    suppliedReport({
      kind: 'link',
      opened: false,
      readable: false,
      seekable: false,
      problem: 'unreadable',
    }),
    suppliedReport({
      kind: 'link',
      opened: false,
      readable: true,
      seekable: true,
    }),
    suppliedReport({
      kind: 'file',
      opened: true,
      readable: true,
      seekable: true,
    }),
    suppliedReport({
      kind: 'file',
      opened: false,
      readable: true,
      seekable: true,
    }),
  ]
  for (const report of reports) {
    assert.ok(report.message.length > 0)
    assert.ok(!report.message.includes('media.example'))
    assert.ok(!report.message.includes('SIGNED'))
  }
  assert.deepEqual(
    reports.map((report) => report.ok),
    [true, true, true, false, false, false, false, true, false],
  )
  assert.match(reports[0].message, /toca direto/)
  assert.match(reports[1].message, /CORS/)
  assert.match(reports[2].message, /avançar/)
  assert.match(reports[3].message, /recusou/)
  assert.match(reports[4].message, /expirou/)
  assert.match(reports[6].message, /formato/)
  assert.match(reports[8].message, /formato/)
})

void test('the phone app tells the same outcomes for its own player', () => {
  const app = (check: Parameters<typeof suppliedReport>[0]) =>
    suppliedReport(check, 'app').message
  const failed = { opened: false, readable: true, seekable: false } as const
  assert.equal(
    app({ kind: 'link', ...failed, problem: 'expired' }),
    'O link expirou ou o arquivo não existe mais.',
  )
  assert.equal(
    app({ kind: 'link', ...failed, problem: 'denied' }),
    'O servidor do link recusou o acesso.',
  )
  assert.equal(
    app({ kind: 'file', ...failed }),
    'Este aparelho não abre o formato deste arquivo.',
  )
  assert.equal(
    app({ kind: 'file', opened: true, readable: true, seekable: true }),
    'O arquivo deste aparelho toca direto no app.',
  )
  assert.equal(
    app({ kind: 'link', opened: true, readable: true, seekable: false }),
    'O link toca direto no app, mas o servidor não aceita pedir um trecho: avançar pode não funcionar.',
  )
})
