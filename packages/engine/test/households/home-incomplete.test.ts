import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { type Fixture, useFixture } from '../fixture.ts'
import { recordFailure, RECORDED, recordingsCopy } from '../sources/support.ts'
import { homeEngine, idsOf, see, workerHome } from './home-engine.ts'

// A home made while a source did not answer (#2686, #5291). One title whose answer never comes made every open of Início
// rank everything again: 4 to 7 s each on the VPS.

const MINUTE = 60_000

/** Bruno's home, where the OMDb does not answer about the last show of a row
 * of his, which its critics would put first. */
async function homeWithoutOmdb(f: Fixture) {
  const recordings = recordingsCopy(f)
  const vars = (cache: string) => ({
    ...f.vars,
    ...RECORDED,
    FILMES_GRAVACOES: recordings,
    FILMES_CACHE: join(f.root, `${cache}.sqlite`),
  })
  const plain = await homeEngine(vars('plain')).load('bruno')
  const show = idsOf(plain, 'series').at(-1)!
  writeFileSync(
    join(recordings, 'omdb', `${show}.json`),
    JSON.stringify({ Response: 'True', Metascore: '100' }),
  )
  recordFailure(recordings, 'omdb', show, { motivo: 'HTTP 503' })
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
  onTestFinished(() => void vi.useRealTimers())
  return {
    home: workerHome(vars('home')),
    whole: () => homeEngine(vars('whole')).load('bruno'),
    recover: () => rmSync(join(recordings, 'omdb', `${show}.falha.json`)),
    later: (ms: number) => vi.setSystemTime(Date.now() + ms),
  }
}

test('without the answer of a source, the next opens make no home', async () => {
  const { home, later } = await homeWithoutOmdb(useFixture())
  const rows = await home.load('bruno')
  for (let n = 0; n < 3; n++) {
    later(MINUTE)
    expect(await home.load('bruno')).toEqual(rows)
  }
  expect(home.made()).toBe(1)
})

test('some minutes later the old rows answer once more, and the whole ones replace them', async () => {
  const { home, whole, recover, later } = await homeWithoutOmdb(useFixture())
  const rows = await home.load('bruno')
  recover()
  const complete = idsOf(await whole(), 'series')
  expect(complete).not.toEqual(idsOf(rows, 'series'))
  later(6 * MINUTE)
  expect(await home.load('bruno')).toEqual(rows)
  await expect
    .poll(async () => idsOf(await home.load('bruno'), 'series'), {
      timeout: 10_000,
    })
    .toEqual(complete)
  // Whole, they serve for the day.
  later(60 * MINUTE)
  await home.load('bruno')
  expect(home.made()).toBe(2)
})

test('a change of her taste makes a new home before those minutes end', async () => {
  const { home } = await homeWithoutOmdb(useFixture())
  const rows = await home.load('bruno')
  const seen = idsOf(rows, 'para-voce')[0]!
  await see(home, seen)
  expect(idsOf(await home.load('bruno'), 'para-voce')).not.toContain(seen)
  await expect.poll(home.made, { timeout: 10_000 }).toBe(2)
})
