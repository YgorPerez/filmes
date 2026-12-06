import { makeEngine } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { comparePage, statsPage } from './stats'

describe('statsPage', () => {
  it('gives her name and her Estatísticas of all time', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const page = await statsPage(engine, 'bruno')
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.name).toBe('Bruno')
      expect(page.stats.person).toBe('bruno')
      expect(page.stats.period).toBe('all')
      expect(page.stats.totals.films).toBeGreaterThan(0)
      expect(page.stats.ratings.count).toBeGreaterThan(0)
      // Bruno has no Assistida with a day: no Retrospectiva yet.
      expect(page.reviewYears).toEqual([])
    } finally {
      await engine.dispose()
    }
  })

  it('gives her Estatísticas of a year, with the years for the tabs', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const all = await statsPage(engine, 'bruno')
      if (all === null || all === 'unknown') throw new Error(String(all))
      const year = 2024
      const page = await statsPage(engine, 'bruno', year)
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.stats.period).toEqual({ year })
      expect(page.stats.calendar.years).toEqual(all.stats.calendar.years)
    } finally {
      await engine.dispose()
    }
  })

  it('says unknown for a name of no one', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      expect(await statsPage(engine, 'ninguem')).toBe('unknown')
    } finally {
      await engine.dispose()
    }
  })
})

describe('comparePage', () => {
  it('gives the two side by side, in the order asked', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const page = await comparePage(engine, 'bruno', 'quim')
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.people.map((p) => p.name)).toEqual(['Bruno', 'Quim'])
      expect(page.shared).toBe(4)
    } finally {
      await engine.dispose()
    }
  })

  it('says unknown for a name of no one, or one Pessoa twice', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      expect(await comparePage(engine, 'bruno', 'ninguem')).toBe('unknown')
      expect(await comparePage(engine, 'bruno', 'bruno')).toBe('unknown')
    } finally {
      await engine.dispose()
    }
  })
})
