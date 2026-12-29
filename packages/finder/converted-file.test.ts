import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ConversionFailures,
  conversionAttempt,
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

await test('a file the converter refused rests for 5 minutes in this page, and no other does (#2879, #4917)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  converterFailed({ ...file, download: 'HEVC' })
  converterFailed({ ...file, download: 'OTHER' })
  assert.equal(converterRests('HEVC'), true)
  assert.equal(converterRests('H264'), false)
  t.mock.timers.tick(5 * 60_000)
  assert.equal(converterRests('HEVC'), false)
  converterFailed({ ...file, download: 'HEVC' })
  converterWorked()
  assert.equal(converterRests('HEVC'), false)
})

await test('a pick by hand may ask again for what only did not come, never for a refusal (#4783)', () => {
  const failures = conversionAttempt()()
  const at = (second: number) => failures.piece(file, 'ger1', second)
  for (const _ of [1, 2]) failures.missing(file.download, 503)
  at(1).fail({ stage: 'first_byte', answer: 'silent' })
  failures.decode(file, 'ger1', 2)
  at(3).fail({ stage: 'first_byte', answer: 'refused', status: 416 })
  failures.again('OTHER')
  assert.equal(failures.mayAsk(file.download), false)
  failures.again(file.download)
  assert.equal(failures.mayAsk(file.download), true)
  assert.deepEqual(
    [1, 2, 3].map((second) => at(second).previous?.answer),
    [undefined, 'decode', 'refused'],
  )
  failures.missing(file.download, 451)
  failures.again(file.download)
  assert.equal(failures.mayAsk(file.download), false)
})

await test('what the converter did is told once, and again when it changes; a refusal, a limit and a picture that does not decode are not of the service (#4917)', () => {
  const told: boolean[] = []
  const failures = new ConversionFailures()
  failures.heard('FILE', (gave) => told.push(gave))
  failures.gaveNone(file, {
    answer: 'refused',
    stage: 'first_byte',
    status: 403,
  })
  failures.gaveNone(file, {
    answer: 'unreachable',
    stage: 'first_byte',
    status: 429,
  })
  failures.gaveNone(file, { answer: 'decode', stage: 'playback' })
  assert.deepEqual(told, [])
  failures.gaveNone(file, {
    answer: 'unreachable',
    stage: 'first_byte',
    status: 503,
  })
  failures.gaveNone(file, { answer: 'silent', stage: 'first_byte' })
  failures.gave(file)
  failures.gave(file)
  assert.deepEqual(told, [false, true])
})
