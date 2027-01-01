// Offline integration controls for the compiled worker, using only the public
// JFK fixture bundled with whisper.cpp v1.8.2. Never echo child output.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [executable, model, vad, source] = process.argv.slice(2)
const wav = readFileSync(join(source, 'samples', 'jfk.wav'))
const header = wav.indexOf('data')
assert.equal(header, 70)
const pcm = wav.subarray(header + 8)
assert.equal(pcm.length, 11 * 32000)

function run(input: Buffer, status = 0, models = [model, vad]) {
  const result = spawnSync(executable, models, {
    input,
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 16384,
    encoding: 'utf8',
  })
  assert.equal(result.status, status)
  assert.equal(result.stderr.length, 0)
  if (status) {
    assert.equal(result.stdout.length, 0)
    return null
  }
  const match = /^([a-z]{2,3}) (\d+(?:\.\d+)?) (\d+) (\d+)\r?\n$/.exec(
    result.stdout,
  )
  assert.ok(match)
  return {
    language: match[1],
    probability: Number(match[2]),
    segments: Number(match[3]),
    speechMs: Number(match[4]),
  }
}

const paused = run(
  Buffer.concat([
    pcm.subarray(0, 32000),
    Buffer.alloc(5 * 32000),
    pcm.subarray(5 * 32000, 6 * 32000),
  ]),
)
assert.ok(paused && paused.speechMs > 0 && paused.speechMs < 3000)
const speech = run(pcm)
assert.ok(speech && speech.language === 'en' && speech.probability >= 0.9)
assert.ok(
  speech.segments >= 2 && speech.speechMs >= 3000 && speech.speechMs <= 11000,
)
assert.deepEqual(run(Buffer.alloc(32000)), {
  language: 'und',
  probability: 0,
  segments: 0,
  speechMs: 0,
})
run(Buffer.alloc(0), 2)
run(Buffer.alloc(1), 2)
run(Buffer.alloc(30 * 32000 + 2), 2)
run(pcm, 3, ['', vad])
run(pcm, 4, [model, ''])
