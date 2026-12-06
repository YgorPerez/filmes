import { describe, expect, it } from 'vite-plus/test'
import { groupSlugs } from './group-stats'
import { groupStatsPath } from './paths'

describe('the group Estatísticas address (#623)', () => {
  it('reads each slug once, in order, from `?p=`', () => {
    expect(groupSlugs('bruno, iara,,bruno')).toEqual(['bruno', 'iara'])
    expect(groupSlugs(undefined)).toEqual([])
    expect(groupSlugs(['bruno'])).toEqual([])
  })

  it('writes the slugs back as the page reads them', () => {
    const path = groupStatsPath(['bruno', 'iara'])
    expect(path).toBe('/estatisticas/grupo?p=bruno,iara')
    expect(
      groupSlugs(new URL(path, 'https://x').searchParams.get('p')),
    ).toEqual(['bruno', 'iara'])
  })
})
