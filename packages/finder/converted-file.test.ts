import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  convertedQuality,
  converterFailed,
  converterRests,
  converterWorked,
  pieceAddress,
} from './converted-file.ts'

const file = {
  download: 'FILE',
  url: 'https://4.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
  duration: 2693,
  audio: [{ track: 'ger1', language: 'ger' }],
}

await test('a piece is asked for by its track and second, and above 1080p in 1080p (#2879)', () => {
  assert.equal(
    pieceAddress(file, 'ger1', 607),
    'https://4.stream.real-debrid.com/t/X/ger1/none/aac/full.mp4?t=607',
  )
  assert.match(
    pieceAddress({ ...file, quality: convertedQuality(2160) }, 'ger1', 0),
    /\/1080p_8mbps\.mp4\?t=0$/,
  )
  assert.equal(convertedQuality(1080), undefined)
})

await test('a file the converter refused rests for 5 minutes, and two in a row rest it for all (#2879)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  converterFailed({ ...file, download: 'HEVC' })
  assert.equal(converterRests('HEVC'), true)
  assert.equal(converterRests('H264'), false)
  assert.equal(converterRests(), false)
  converterFailed({ ...file, download: 'OTHER' })
  assert.equal(converterRests('H264'), true)
  t.mock.timers.tick(5 * 60_000)
  assert.equal(converterRests('HEVC'), false)
  converterFailed({ ...file, download: 'HEVC' })
  converterWorked()
  assert.equal(converterRests('HEVC'), false)
})
