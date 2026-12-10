// "Refeito" since the version her reply answered (#1092): two replies at
// once make two versions, and each Dona counts all of it.
import { describe, expect, it } from 'vite-plus/test'
import { MODEL } from './billboard.fixture'
import { redoneSince } from './billboard-redone'

const seen = MODEL.dropped[0]!
const swapped = {
  position: 2,
  id: 'tt9001107',
  title: 'Cais 2',
  cause: 'swapped' as const,
  reason: 'trocado',
}

/** v1 had 104, 1106 and 1107; v2 took 1106 out and brought 105; v3, the
 * Cartaz now, took 1107 out. */
const THIRD = {
  ...MODEL,
  version: 3,
  earlier: [
    { version: 1, films: ['tt9000104', 'tt9001106', 'tt9001107'], dropped: [] },
    {
      version: 2,
      films: ['tt9000104', 'tt9001107', 'tt9000105'],
      dropped: [seen],
    },
  ],
  dropped: [swapped],
}

describe('Refeito (#1092)', () => {
  it('counts every version since the one she replied to', () => {
    const redone = redoneSince(THIRD, 1)
    expect(redone.left).toBe(2)
    expect(redone.dropped.map((d) => d.reason)).toEqual([
      'Iara já viu',
      'trocado',
    ])
    expect(redone.arrived).toBe(1)
  })

  it('counts this version alone when she replied to the one before, or no one says which', () => {
    for (const since of [2, undefined]) {
      const redone = redoneSince(THIRD, since)
      expect([redone.left, redone.arrived]).toEqual([1, 1])
      expect(redone.dropped).toEqual([swapped])
    }
  })

  it('counts nothing when her reply made no new version (#1286)', () => {
    expect(redoneSince(THIRD, 3)).toEqual({ left: 0, dropped: [], arrived: 0 })
  })

  it('counts this version alone when the version she replied to is not kept', () => {
    const redone = redoneSince({ ...THIRD, earlier: undefined }, 1)
    expect([redone.left, redone.arrived]).toEqual([1, 1])
  })

  it('counts a film gone with no version saying why, and names no reason for it', () => {
    const v1 = THIRD.earlier[0]!
    const redone = redoneSince(
      {
        ...THIRD,
        earlier: [
          { ...v1, films: [...v1.films, 'tt9009999'] },
          THIRD.earlier[1]!,
        ],
      },
      1,
    )
    expect(redone.left).toBe(3)
    expect(redone.dropped.map((d) => d.reason)).toEqual([
      'Iara já viu',
      'trocado',
    ])
  })
})
