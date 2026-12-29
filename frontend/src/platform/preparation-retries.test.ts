import {
  idOf,
  STEPPED,
  PLAIN,
  without,
  preparing,
  PREPARING,
  LOOK_MS,
  type Device,
  pollPreparation,
  downloads,
  SERVICES,
  APART_MS,
  tvFiles,
} from '../../test/preparing-playback'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { LIMITS } from '../../server/preparation'
import { rejected } from '../../test/real-debrid'

test.each(SERVICES)(
  '%s: one that does not move for 3 minutes gives its turn to the next, and one that moves is waited for',
  async (service) => {
    const { device, prepares, urls } = await downloads(useFixture(), service)
    await device(STEPPED)
    for (let percent = 1; percent < 60; percent++) {
      prepares(percent)
      expect(await device(STEPPED)).toMatchObject(preparing('b'))
      // Each step just before the limit: two hours and a half in all.
      for (let at = 0; at < LIMITS.stoppedMs - LOOK_MS; at += 5 * LOOK_MS) {
        vi.setSystemTime(Date.now() + 5 * LOOK_MS)
        await device(STEPPED)
      }
    }
    prepares('stopped')
    const { ms, advance } = await pollPreparation(device, STEPPED)
    expect(ms).toBe(LIMITS.stoppedMs)
    expect(advance).toMatchObject({ fileId: idOf('b'), slow: true })
    // The same for who has no steps, with English in the same answer.
    expect(await device(PLAIN)).toMatchObject({
      url: urls('a'),
      failures: { [idOf('b')]: 'file_stalled' },
    })
  },
)

test.each(SERVICES)('%s: the queue has 10 minutes', async (service) => {
  const { device, prepares, urls } = await downloads(useFixture(), service)
  await device(PLAIN)
  prepares('queued')
  expect(await pollPreparation(device, PLAIN)).toMatchObject({
    ms: LIMITS.queuedMs,
    url: urls('a'),
  })
})

test.each(SERVICES)(
  '%s: looks that fail are no stop, and when nobody can tell she is asked, never given English',
  async (service) => {
    const { device, prepares, hooks, looks, urls } = await downloads(
      useFixture(),
      service,
    )
    await device(PLAIN)
    prepares(10)
    // One look between two good ones.
    const down = () => rejected(503, 25)
    hooks.set(looks, down)
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    hooks.clear()
    prepares(20)
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    hooks.set(looks, down)
    for (const body of [PLAIN, STEPPED]) {
      const asked = await pollPreparation(device, body)
      expect(asked).toMatchObject({ ms: LIMITS.withoutNewsMs, unknown: true })
      expect(asked.fileId ?? asked.advance?.fileId).toBe(idOf('b'))
    }
    hooks.clear()
    // "Próxima fonte": she asks for what comes after it, in any language.
    expect(await device(without('b'))).toMatchObject({ url: urls('a') })
  },
)
/** Looks further apart than a minute, as with a network that comes and goes. */
async function spaced(device: Device, body: object) {
  for (let ms = 0; ms <= 60 * 60_000; ms += APART_MS) {
    const answer = await device(body)
    const unknown = answer.unknown ?? answer.advance?.unknown
    const said = answer.error ?? answer.advance?.reason
    if (said !== 'preparing' || unknown) return { ms, said, unknown }
    vi.setSystemTime(Date.now() + APART_MS)
  }
  throw new Error('it never ends')
}
const ASKED = { ms: 2 * APART_MS, said: 'preparing', unknown: true }
test.each(
  SERVICES.flatMap((service) =>
    (['queued', 'stopped', 'down'] as const).map((how) => ({ service, how })),
  ),
)(
  '$service, $how: with looks over a minute apart she is asked, and has the same time again once she says so',
  async ({ service, how }) => {
    const { device, prepares, hooks, looks } = await downloads(
      useFixture(),
      service,
    )
    for (const [name, body] of Object.entries({ PLAIN, STEPPED })) {
      const play = { ...body, play: `${name}-${service}` }
      await device({ ...play, pressed: true })
      prepares(10)
      expect(await device(play)).toMatchObject(
        name === 'PLAIN' ? PREPARING : preparing('b'),
      )
      if (how === 'down') hooks.set(looks, () => rejected(503, 25))
      else prepares(how)
      expect(await spaced(device, play)).toEqual(ASKED)
      // The answer may be lost: only she starts the times again.
      expect(await spaced(device, play)).toEqual({ ...ASKED, ms: 0 })
      await device({ ...play, pressed: true })
      vi.setSystemTime(Date.now() + APART_MS)
      expect(await spaced(device, play)).toEqual({ ...ASKED, ms: APART_MS })
      hooks.clear()
    }
  },
)
test.each(
  SERVICES.flatMap((service) =>
    (['list', 'pick'] as const).map((what) => ({ service, what })),
  ),
)(
  '$service, $what: "Tentar novamente" on a TV has all of the time again, once for each press',
  async ({ service, what }) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const tv = tvFiles(device, `tv-${what}-${service}`)[what]
    const untilAsked = async () => {
      for (let looks = 1; looks < 100; looks++) {
        if ((await tv.look()) === 'asked') return looks
        vi.setSystemTime(Date.now() + APART_MS)
      }
      return 'never'
    }
    await tv.look()
    prepares(10)
    expect(await tv.look()).toBe('waits')
    prepares('queued')
    expect(await untilAsked()).toBe(3)
    for (let press = 0; press < 2; press++) {
      tv.again()
      expect(await untilAsked()).toBe(3)
    }
  },
)

test.each(
  (['list', 'pick'] as const).flatMap((what) =>
    (['the look', 'its answer'] as const).map((lost) => ({ what, lost })),
  ),
)(
  '$what: her press on a TV counts also when $lost is lost',
  async ({ what, lost }) => {
    const { device, prepares } = await downloads(useFixture(), 'torbox')
    const { lose, ...tv } = tvFiles(device, `lost-${what}-${lost.length}`)
    const looks: (string | undefined)[] = []
    const look = async (after: number) => {
      looks.push(await tv[what].look())
      vi.setSystemTime(Date.now() + after)
    }
    await look(LOOK_MS)
    prepares(10)
    await look(LOOK_MS)
    prepares('queued')
    while (looks.at(-1) !== 'asked') await look(APART_MS)
    looks.length = 0
    tv[what].again()
    lose(lost)
    await look(LOOK_MS)
    // From the first that is answered, all of the time.
    for (let at = 0; at < 3; at++) await look(APART_MS)
    expect(looks).toEqual([undefined, 'waits', 'waits', 'asked'])
  },
)
