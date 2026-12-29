import assert from 'node:assert/strict'
import test from 'node:test'
import { cardPictures } from './card-pictures.ts'
import { receiveFailures } from './failure-report.ts'

void test('failed artwork may retry without reporting links, error text or each repeat', async () => {
  const reports: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (report, watchers) => reports.push([report, watchers]),
  })
  try {
    const uri = 'https://example.org/private'
    let attempts = 0
    const pictures = cardPictures(async () => {
      attempts++
      if (attempts === 1) throw new Error(uri)
      return attempts > 2
    })
    await pictures.fetch(uri)
    await pictures.fetch(uri)
    await pictures.fetch(uri)
    await pictures.fetch(uri)
    assert.equal(attempts, 3)
    pictures.failed(uri)
    pictures.failed(uri)
    assert.deepEqual(reports, [
      [
        {
          operation: 'page',
          code: 'picture_prefetch',
          steps: [{ step: 'prefetch', ago: 0, reason: 'error' }],
        },
        [],
      ],
      [{ operation: 'page', code: 'picture_display' }, []],
    ])
  } finally {
    stop()
  }
})

void test('a picture that did not download says the kind of the native error, and never its link', async () => {
  const uri = 'https://example.org/private'
  const native = (name: string, message: string) =>
    Object.assign(new Error(message), { name, code: 'E_PREFETCH_FAILURE' })
  const cases = [
    [
      native('javax.net.ssl.SSLHandshakeException', 'Trust anchor for ' + uri),
      { reason: 'ssl_handshake_exception' },
    ],
    [
      native(
        'java.io.IOException',
        `Unexpected HTTP code Response{protocol=h2, code=404, message=, url=${uri}}`,
      ),
      { reason: 'io_exception', status: 404 },
    ],
    [native(uri, uri), { reason: 'unknown' }],
  ] as const
  for (const [error, why] of cases) {
    const reports: unknown[] = []
    const stop = receiveFailures({
      leaves: async () => true,
      send: (report) => reports.push(report),
    })
    try {
      await cardPictures(async () => {
        throw error
      }).fetch(uri)
      assert.deepEqual(reports, [
        {
          operation: 'page',
          code: 'picture_prefetch',
          steps: [{ step: 'prefetch', ago: 0, ...why }],
        },
      ])
      // The server keeps each word as it came.
      assert.match(why.reason, /^[a-z\d]{1,15}(?:_[a-z\d]{1,15})*$/)
    } finally {
      stop()
    }
  }
})
