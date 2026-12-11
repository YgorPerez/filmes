// The Lançamentos' address (#1543): the order and the filters, read from
// the query, written back and turned into `releases`' request.
import { describe, expect, it } from 'vite-plus/test'
import {
  releasesHref,
  releasesRequestOf,
  releasesSearch,
} from './releases-address'

describe('releasesSearch', () => {
  it('keeps each filter, and drops a value that is no filter’s', () => {
    expect(
      releasesSearch({
        ordem: 'nota',
        genero: 'Drama, Ação,Drama',
        onde: 'cinema,8,streaming',
        lista: 'sim',
        visto: 'nao',
        prevista: '7',
      }),
    ).toEqual({
      ordem: 'nota',
      genero: 'Drama,Ação',
      onde: 'cinema,8',
      lista: 'sim',
      visto: 'nao',
      prevista: 7,
    })
    expect(
      releasesSearch({ ordem: 'data', onde: 8, prevista: 9, visto: 'x' }),
    ).toEqual({ onde: '8' })
  })
})

describe('releasesHref and releasesRequestOf', () => {
  it('write the address in a fixed order, and the engine’s request', () => {
    const search = releasesSearch({ visto: 'sim', onde: 'cinema,8' })

    expect(releasesHref({})).toBe('/lancamentos')
    expect(releasesHref(search)).toBe('/lancamentos?onde=cinema%2C8&visto=sim')
    expect(releasesRequestOf(search)).toEqual({
      sort: 'date',
      where: ['cinema', 8],
      seen: 'seen',
    })
    expect(
      releasesRequestOf({ ordem: 'nota', lista: 'sim', prevista: 8 }),
    ).toEqual({ sort: 'predicted', onWatchlist: true, minPredicted: 8 })
  })
})
