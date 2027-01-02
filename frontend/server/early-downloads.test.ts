// TorBox is asked for a download only once nothing that is ready may still play: a file
// that waits to be downloaded holds no turn (#6242).
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  drawListed,
  drawLong,
  drawPlay,
  earlyDownloads,
  named,
  raceClock,
  runRace,
  type Draw,
  type Race,
} from '../test/play-races'

let restore = () => {}
beforeAll(() => {
  for (const level of ['info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockReturnValue(undefined)
  restore = raceClock()
})
afterAll(() => {
  restore()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EPISODES = [undefined, 'plain', 'mapped'] as const
const ASKS = [undefined, true] as const

/** The kinds of play in which a scene plays another file, or has one downloaded. */
async function notPlaying(
  plays: string,
  scene: Omit<Race, 'seed' | 'step' | 'accounts'>,
) {
  const wrong: object[] = []
  for (const episode of EPISODES)
    for (const prefers of ASKS)
      for (const step of [false, true]) {
        const { file, downloads } = await runRace(
          {
            seed: 0,
            step,
            accounts: [{ service: 'torbox', at: 300 }],
            ...scene,
            ...(episode && { episode }),
            ...(prefers && { prefers }),
          },
          'serial',
        )
        if (file?.id !== plays || downloads.length)
          wrong.push({ episode, prefers, step, file: file?.id, downloads })
      }
  return wrong
}

test.each([720, 2160] as const)(
  'a cached HD that names no language plays before a %ip of the last height is downloaded',
  async (height) => {
    const lead = named('a', { height, heldBy: [], added: 'downloads' })
    for (const at of [0, 500])
      expect(
        await notPlaying('b', {
          lastHeight: height,
          addons: [{ at, files: [named('b', { untold: true }), lead] }],
        }),
      ).toEqual([])
  },
)
test.each([8000, 8900, 9000, 9300, 9600, 10_500])(
  'a link that names no language and comes at %i plays before another file is downloaded',
  async (at) => {
    const link = named('b', { link: true, untold: true, takes: 300 })
    const wrong = await notPlaying('b', {
      addons: [
        { at: 0, files: [named('a', { heldBy: [], added: 'downloads' })] },
        { at, files: [link] },
      ],
    })
    expect(wrong).toEqual([])
  },
)

const SERVICES: [string, Draw][] = [
  ['TorBox', { services: ['torbox'] }],
  ['TorBox with NZBs', { services: ['torbox'], usenet: true }],
  ['Real-Debrid and TorBox', { services: ['real-debrid', 'torbox'] }],
  ['TorBox and Real-Debrid', { services: ['torbox', 'real-debrid'] }],
  [
    'TorBox with NZBs and Real-Debrid',
    { services: ['torbox', 'real-debrid'], usenet: true },
  ],
  ['a Finder key', { shared: true }],
]
const listed = { links: true, slowAccounts: true } as const
const DRAWS: [string, typeof drawPlay, Draw][] = [
  ['short', drawPlay, {}],
  ['slow', drawPlay, { isSlow: true }],
  ['long', drawLong, {}],
  ['long and late', drawLong, { late: true }],
  ['listed', drawListed, listed],
  ['listed and late', drawListed, { ...listed, late: true }],
]
test.each(SERVICES)(
  'nothing is downloaded while what is ready may still play (%s)',
  async (_, services) => {
    const early: string[] = []
    for (const [name, draw, more] of DRAWS)
      for (let seed = 1; seed <= 40; seed++) {
        const race = draw(seed, {
          ...services,
          ...more,
          untold: true,
          watched: true,
          ...(seed % 2 && { episodes: true }),
          ...(seed % 4 > 1 && { prefers: true }),
        })
        const found = earlyDownloads(race, await runRace(race, 'serial'))
        if (found.length) early.push(`${name}, seed ${String(seed)}`)
      }
    expect(early).toEqual([])
  },
)
