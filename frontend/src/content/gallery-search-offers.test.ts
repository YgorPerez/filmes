// The Galeria's offer types and year shortcuts in the address (#1177):
// `oferta` only beside a service, in one order, and never the default;
// `ano` one of two; each becomes the engine's request.
import { describe, expect, it } from 'vite-plus/test'
import {
  browseRequestOf,
  filtersOn,
  galleryHref,
  gallerySearch,
  offerField,
  offersOf,
} from './gallery-search'

describe('oferta', () => {
  it('reads a comma list or a form’s repeated field, in the address’s order', () => {
    expect(gallerySearch({ servico: '8', oferta: 'compra,aluguel' })).toEqual({
      servico: 8,
      oferta: 'aluguel,compra',
    })
    expect(
      gallerySearch({ servico: '8', oferta: ['gratis', 'aluguel', 'x'] }),
    ).toEqual({ servico: 8, oferta: 'gratis,aluguel' })
  })

  it('is dropped when it says the default, nothing, or with no service on', () => {
    expect(
      gallerySearch({ servico: '8', oferta: 'gratis,assinatura' }),
    ).toEqual({ servico: 8 })
    expect(gallerySearch({ servico: '8', oferta: 'nada' })).toEqual({
      servico: 8,
    })
    expect(gallerySearch({ genero: 'Drama', oferta: 'aluguel' })).toEqual({
      genero: 'Drama',
    })
    expect(gallerySearch({ 'sem-servico': '8', oferta: 'aluguel' })).toEqual({
      'sem-servico': 8,
      oferta: 'aluguel',
    })
  })

  it('says which offers count, the default with none', () => {
    expect(offersOf({})).toEqual(['assinatura', 'gratis'])
    expect(offersOf({ oferta: 'aluguel,compra' })).toEqual([
      'aluguel',
      'compra',
    ])
    // A form's repeated field, before the address is rewritten.
    expect(offersOf({ oferta: ['compra', 'aluguel'] })).toEqual([
      'aluguel',
      'compra',
    ])
    expect(offerField([])).toBeUndefined()
    expect(offerField(['compra'])).toBe('compra')
  })

  it('goes in the link and becomes the request’s offer types', () => {
    const search = gallerySearch({ servico: '8', oferta: 'assinatura,aluguel' })

    expect(galleryHref(search)).toBe(
      '/explorar?servico=8&oferta=assinatura%2Caluguel',
    )
    expect(browseRequestOf(search, 'bruno').offerTypes).toEqual([
      'subscription',
      'rent',
    ])
    expect(browseRequestOf({ servico: 8 }, 'bruno').offerTypes).toBeUndefined()
    expect(filtersOn(search)).toBe(2)
  })
})

describe('ano', () => {
  it('is “este” or “passado”, anything else dropped', () => {
    expect(gallerySearch({ ano: 'este' })).toEqual({ ano: 'este' })
    expect(gallerySearch({ ano: 'passado' })).toEqual({ ano: 'passado' })
    expect(gallerySearch({ ano: '2024' })).toEqual({})
  })

  it('becomes the request’s year shortcut, which the engine counts from Today', () => {
    expect(browseRequestOf({ ano: 'este' }, 'bruno').releaseYear).toBe('this')
    expect(browseRequestOf({ ano: 'passado' }, 'bruno').releaseYear).toBe(
      'last',
    )
    expect(browseRequestOf({}, 'bruno').releaseYear).toBeUndefined()
    expect(galleryHref({ ano: 'passado', ordem: 'nota' })).toBe(
      '/explorar?ano=passado&ordem=nota',
    )
    expect(filtersOn({ ano: 'este' })).toBe(1)
  })
})
