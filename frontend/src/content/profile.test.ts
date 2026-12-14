import { describe, expect, it } from 'vite-plus/test'
import { profileNotice, profilePageNumber } from './profile'
import {
  groupSlugs,
  slugList,
  groupReviewAddress as groupReview,
  kindSearch,
  pairOfSlugs,
  searchKind,
  statsAddress,
  pathYear,
  reviewAddress,
  searchYear,
} from './stats'
import { groupStatsPath } from './paths'
import { publicReviewAddress, publicStatsAddress } from './public-stats'

describe('the Perfil query', () => {
  it('keeps only a page from 1, else the first', () => {
    expect(profilePageNumber('3')).toBe(3)
    for (const value of ['0', '-1', '1.5', 'x', undefined])
      expect(profilePageNumber(value)).toBe(1)
  })

  it('keeps only a notice the switch says', () => {
    expect(profileNotice('fechado')).toBe('fechado')
    expect(profileNotice('aberto')).toBe('aberto')
    expect(profileNotice('outro')).toBeUndefined()
    expect(profileNotice(3)).toBeUndefined()
  })
})

{
  // the group Estatísticas address (#623):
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
}

{
  // What the Estatísticas' and the Retrospectiva's server functions take
  // (#620–#629, map #586): a slug, a year of four digits, a kind, a Casa or
  // a group; anything else is refused before the engine.

  it('reads the kind in the address, the films unless it names another', () => {
    expect(searchKind('series')).toBe('shows')
    expect(searchKind('tudo')).toBe('all')
    expect(searchKind('filmes')).toBe('films')
    expect(searchKind(undefined)).toBe('films')
    expect(kindSearch('series')).toBe('series')
    expect(kindSearch(undefined)).toBeUndefined()
  })

  it('takes her slug, the year tab, or all time, and the kind', () => {
    expect(statsAddress({ person: 'bruno', year: '2025' })).toEqual({
      person: 'bruno',
      year: 2025,
      kind: 'films',
    })
    expect(statsAddress({ person: 'bruno', kind: 'shows' })).toEqual({
      person: 'bruno',
      year: null,
      kind: 'shows',
    })
    expect(statsAddress({ person: 'bruno', kind: 'tudo' })).toMatchObject({
      kind: 'films',
    })
    expect(() => statsAddress(undefined)).toThrow('slug required')
    expect(pairOfSlugs({ a: 'bruno', b: 'iara' })).toEqual({
      a: 'bruno',
      b: 'iara',
    })
    expect(() => pairOfSlugs(null)).toThrow('slug required')
  })

  it('takes a year of four digits in the Retrospectiva’s path', () => {
    expect(pathYear('2025')).toBe(2025)
    expect(pathYear('25')).toBeNull()
    expect(pathYear('tudo')).toBeNull()
    expect(reviewAddress({ person: 'bruno', year: 2025 })).toEqual({
      person: 'bruno',
      year: 2025,
    })
    expect(() => reviewAddress({ person: 'bruno', year: '2025' })).toThrow(
      'year required',
    )
    expect(() => reviewAddress(undefined)).toThrow('year required')
  })

  it('takes a Casa or a group for the Retrospectiva of many', () => {
    expect(groupReview({ household: 'casa-do-bruno', year: 2025 })).toEqual({
      who: { household: 'casa-do-bruno' },
      year: 2025,
    })
    expect(groupReview({ people: ['bruno', 'iara'], year: 2025 })).toEqual({
      who: { people: ['bruno', 'iara'] },
      year: 2025,
    })
    expect(
      groupReview({ household: '', people: ['bruno'], year: 2025 }),
    ).toEqual({ who: { people: ['bruno'] }, year: 2025 })
    expect(() => groupReview({ people: [3], year: 2025 })).toThrow(
      'household or people required',
    )
    expect(() => groupReview({ household: 'casa', year: 20.5 })).toThrow(
      'year required',
    )
    expect(() => groupReview(null)).toThrow('year required')
  })

  it('takes the group’s slugs as a list of text', () => {
    expect(slugList(['bruno', 'iara'])).toEqual(['bruno', 'iara'])
    expect(() => slugList('bruno')).toThrow('slugs required')
    expect(() => slugList(['bruno', 1])).toThrow('slugs required')
  })

  it('takes her handle and a year on the Perfil', () => {
    expect(publicStatsAddress({ handle: 'ana', year: 2024 })).toEqual({
      handle: 'ana',
      year: 2024,
    })
    expect(publicStatsAddress({ handle: 'ana' })).toEqual({
      handle: 'ana',
      year: null,
    })
    expect(() => publicStatsAddress(undefined)).toThrow('slug required')
    expect(publicReviewAddress({ handle: 'ana', year: 2024 })).toEqual({
      handle: 'ana',
      year: 2024,
    })
    expect(() => publicReviewAddress({ handle: 'ana' })).toThrow(
      'year required',
    )
    expect(() => publicReviewAddress(undefined)).toThrow('year required')
  })
}

{
  // The year tab of the Estatísticas in the address (#621).

  // searchYear:
  it('reads a year of four digits, as text or as the number the router parsed', () => {
    expect(searchYear('2025')).toBe(2025)
    expect(searchYear(2024)).toBe(2024)
  })

  it('is all time for anything else', () => {
    for (const value of [undefined, '', 'tudo', '25', '20251', 2025.5, null])
      expect(searchYear(value)).toBeNull()
  })
}
