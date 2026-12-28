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
      [{ operation: 'page', code: 'picture_prefetch' }, []],
      [{ operation: 'page', code: 'picture_display' }, []],
    ])
  } finally {
    stop()
  }
})
