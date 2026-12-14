// Pedir filme's live count (#1634): the request as the Galeria counts the
// Candidatos, and what it leaves out.
import { describe, expect, it } from 'vite-plus/test'
import { countRequestOf } from './session-request'

describe('countRequestOf', () => {
  it('counts the Candidatos of the list filters, the years and the minimums', () => {
    const asked = countRequestOf({
      kind: 'show',
      since: 1990,
      minRating: 8,
      filters: {
        include: { genres: ['Drama'], services: [8] },
        exclude: { countries: ['Q30'] },
        topRated: true,
      },
    })

    expect(asked.request).toEqual({
      candidates: true,
      kind: 'show',
      since: 1990,
      minRating: 8,
      topRated: true,
      include: { genres: ['Drama'] },
      exclude: { countries: ['Q30'] },
    })
    expect(asked.narrowing).toEqual(['limites', 'genero', 'origem'])
    expect(asked.uncounted).toEqual(['services'])
  })

  it('reads "Só esses climas", Com fulano and the "só" tags as the include side', () => {
    const asked = countRequestOf({
      onlyMoods: ['leve'],
      withPeople: ['Q1'],
      onlyTags: ['heist'],
      filters: { include: { moods: ['tenso'] } },
    })

    expect(asked.request.include).toEqual({
      moods: ['tenso', 'leve'],
      people: ['Q1'],
      tags: ['heist'],
    })
    expect(asked.narrowing).toEqual(['clima', 'parecido', 'tags'])
  })
})

describe('countRequestOf duration and unsupported filters', () => {
  it('counts the duration, the Tempo step narrowing it', () => {
    const asked = countRequestOf({ minDuration: 90, maxDuration: 120 })

    expect(asked.request).toEqual({
      candidates: true,
      minDuration: 90,
      maxDuration: 120,
    })
    expect(asked.narrowing).toEqual(['tempo'])
    expect(asked.uncounted).toEqual([])
  })

  it('names what it cannot count, and counts nothing for it', () => {
    const asked = countRequestOf({
      onlyOurs: {},
      child: 9,
      noSad: true,
      watchlistOnly: true,
      similar: ['tt0000001'],
    })

    expect(asked.request).toEqual({ candidates: true })
    expect(asked.uncounted).toEqual([
      'services',
      'child',
      'themes',
      'lists',
      'similar',
    ])
    expect(asked.narrowing).toEqual([])
  })
})
