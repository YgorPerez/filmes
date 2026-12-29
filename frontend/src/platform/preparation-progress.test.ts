import {
  idOf,
  STEPPED,
  PLAIN,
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

/** In looks. */
const NINE_MINUTES = (9 * 60_000) / LOOK_MS
/** The looks of each player at a download at which bytes come in and the percentage
 * stays where it is, until she is asked; `pressed` as each says it. */
const PLAYERS = {
  'the app and the site': (device: Device, play: string) => {
    let pressed: true | string = true
    return {
      again: () => void (pressed = true),
      async look() {
        const { advance } = await device({ ...STEPPED, play, pressed })
        pressed = advance!.fileId
        return advance!.unknown ? 'asked' : advance!.reason
      },
    }
  },
  "a TV's page and Cast": (device: Device, play: string) => {
    const { list } = tvFiles(device, play)
    return {
      again: list.again,
      async look() {
        const said = await list.look()
        return said === 'waits' ? 'preparing' : said
      },
    }
  },
}
test.each(
  SERVICES.flatMap((service) =>
    (Object.keys(PLAYERS) as (keyof typeof PLAYERS)[]).map((player) => ({
      service,
      player,
    })),
  ),
)(
  '$service, $player: bytes that bring no new percentage have her asked after 10 minutes, after each press, and nothing in English starts',
  async ({ service, player }) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const tv = PLAYERS[player](device, `bytes-${player.length}-${service}`)
    await tv.look()
    prepares(10)
    /** How long the player looked before she was asked. */
    const waits = async () => {
      const began = Date.now()
      for (;;) {
        const said = await tv.look()
        if (said !== 'preparing') return [said, Date.now() - began]
        vi.setSystemTime(Date.now() + LOOK_MS)
      }
    }
    expect(await waits()).toEqual(['asked', LIMITS.stageMs])
    for (let press = 0; press < 2; press++) {
      tv.again()
      expect(await waits()).toEqual(['asked', LIMITS.stageMs])
    }
    // It goes on by itself once the percentage does, each 9 minutes, for longer
    // than all of that.
    tv.again()
    for (let look = 0; look < 6 * NINE_MINUTES; look++) {
      if (look % NINE_MINUTES === 0) prepares(11 + look / NINE_MINUTES)
      expect(await tv.look()).toBe('preparing')
      vi.setSystemTime(Date.now() + LOOK_MS)
    }
  },
)

test.each(SERVICES)(
  '%s: a TV that says at every look that she picked the file has the same times',
  async (service) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const pick = { ...PLAIN, manual: true, from: 1, pressed: true }
    const body = { ...pick, expectedFile: idOf('b'), play: `picks-${service}` }
    expect(await device(body)).toMatchObject(PREPARING)
    prepares(10)
    const looks = { ...body, waiting: true }
    await device(looks)
    prepares('stopped')
    expect((await pollPreparation(device, looks)).ms).toBe(LIMITS.stoppedMs)
  },
)

test.each(SERVICES)(
  '%s: the same looks go on for as long as the file comes in',
  async (service) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const play = { ...STEPPED, play: `moves-${service}` }
    await device({ ...play, pressed: true })
    for (let percent = 1; percent < 60; percent++) {
      prepares(percent)
      expect(await device(play)).toMatchObject(preparing('b'))
      vi.setSystemTime(Date.now() + APART_MS)
    }
  },
)

test.each(SERVICES)(
  '%s: a file given up on, or taken out of the account, ends the wait or is asked for once more',
  async (service) => {
    const { device, prepares, urls } = await downloads(useFixture(), service)
    await device(PLAIN)
    prepares('cancelled')
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    prepares('refused')
    expect(await device(PLAIN)).toMatchObject({ url: urls('a') })
  },
)
