import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../fixture.ts'
import {
  heldHome,
  homeEngine,
  idsOf,
  ranked,
  readyHome,
  see,
  workerHome,
} from './home-engine.ts'

// How often, when and after whom the new home behind the last one is made (#5151); what the last one shows meanwhile is in
// `home-while-remade.test.ts`.

test('many writes in a row make one home, and one more after the last', async () => {
  const f = useFixture()
  const { home, rows } = await readyHome(f)
  const { setTimeout: later } = globalThis
  const real = (ms: number) => new Promise((done) => later(done, ms))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  const films = idsOf(ranked(rows)).slice(0, 6)
  for (const film of new Set(films)) {
    await see(home, film)
    expect(idsOf(ranked(await home.load('bruno')))).not.toContain(film)
  }
  expect(home.made()).toBe(2)
  home.release()
  // The worker takes real time, and the wait for quiet a fake one.
  const goOn = async (until: () => boolean) => {
    for (let n = 0; n < 1000 && !until(); n++) {
      await vi.advanceTimersByTimeAsync(1000)
      await real(5)
    }
  }
  await goOn(() => home.made() === 3)
  expect(home.made()).toBe(3)
  // The last one is current: the next open starts none.
  const fresh = idsOf(await homeEngine(f.vars).load('bruno'), 'series')
  let current = false
  await goOn(() => {
    void home.load('bruno').then(
      (now) => {
        current ||= idsOf(now, 'series').join() === fresh.join()
      },
      () => {},
    )
    return current
  })
  expect(home.made()).toBe(3)
})

test('who waits for hers goes before a home made behind', async () => {
  const f = useFixture()
  const home = heldHome(f.vars)
  await home.load('bruno')
  const rows = await home.load('iara')
  home.hold()
  const order = () => home.asked.slice(2).map((request) => request.person)
  await see(home, 'tt9000303')
  await home.load('bruno')
  await expect.poll(order).toEqual(['bruno'])
  await see(home, idsOf(rows, 'para-voce')[0]!, 'iara')
  await home.load('iara')
  const rosa = home.load('rosa')
  await expect.poll(order).toEqual(['bruno', 'rosa'])
  home.release()
  await rosa
  await expect
    .poll(order, { timeout: 10_000 })
    .toEqual(['bruno', 'rosa', 'iara'])
})

test('a home that fails behind the last says why in the log, and only its kind', async () => {
  const f = useFixture()
  let failing = false
  const home = workerHome(f.vars, () =>
    failing ? Promise.reject(new TypeError('bruno SECRET')) : Promise.resolve(),
  )
  const rows = await home.load('bruno')
  const said: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...line) => {
    said.push(line.map(String).join(' '))
  })
  onTestFinished(() => log.mockRestore())
  failing = true
  await see(home, idsOf(rows, 'para-voce')[0]!)
  await home.load('bruno')
  await expect
    .poll(() => said.join('\n'))
    .toContain('home: one behind the last not made: TypeError')
  // The next open has the old ones still, and does not try at once.
  expect(await home.load('bruno')).not.toEqual([])
  expect(home.made()).toBe(2)
  expect(said.join('\n')).not.toContain('SECRET')
})
