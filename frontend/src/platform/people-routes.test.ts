import { describe, expect, it } from 'vite-plus/test'
import { doneOf, importsSearch } from '#/content/gallery-search'
import { Route as Queue } from '#/routes/_owner/meu-gosto/fila'
import { Route as ImportPerson } from '#/routes/_owner/pessoas/$pessoa/importar'
import { Route as Person } from '#/routes/_owner/pessoas/$pessoa'
import { Route as List } from '#/routes/_owner/pessoas/index'
import { isRedirect } from '@tanstack/react-router'
import { Route as Screen } from '#/routes/_owner/meu-gosto/notas'

describe('the Imports routes', () => {
  it('keep only a notice, a reason or a count the page knows', () => {
    const person = ImportPerson.options.validateSearch as (
      search: object,
    ) => object
    expect(
      person({ feito: 'trakt', erro: 'arquivo', novos: 3, fora: '2' }),
    ).toEqual({ feito: 'trakt', erro: 'arquivo', novos: 3, fora: 2 })
    expect(
      person({ mudaram: '1', mudou: 'Maré Baixa~9~1', iguais: 2, lista: 'x' }),
    ).toEqual({ mudaram: 1, mudou: 'Maré Baixa~9~1', iguais: 2 })
    expect(
      doneOf(
        importsSearch({
          feito: 'trakt',
          notas: '1',
          mudou: 'Maré Baixa~9~1',
          series: '2',
          episodios: '5',
        }),
      ),
    ).toEqual({
      notice: 'trakt',
      facts: 0,
      ratings: 1,
      seen: 0,
      changed: 0,
      changes: [{ title: 'Maré Baixa', from: 9, to: 1 }],
      repeated: 0,
      watchlist: 0,
      outside: undefined,
      shows: 2,
      episodes: 5,
    })
    // The Trakt read whose shows did not come (#515).
    expect(
      doneOf(importsSearch({ feito: 'sincronizado', semseries: '1' })),
    ).toMatchObject({ notice: 'sincronizado', showsMissing: true })
    expect(person({ semseries: 'x' })).toEqual({})
    // The Guia de início's source cards open their row (#1512).
    expect(person({ fonte: 'netflix' })).toEqual({ fonte: 'netflix' })
    expect(person({ fonte: 'orkut' })).toEqual({})
    expect(
      person({ feito: '<b>', erro: 'x', novos: -1, fora: 'muitos' }),
    ).toEqual({
      feito: undefined,
      erro: undefined,
      novos: undefined,
      fora: undefined,
    })
    const queue = Queue.options.validateSearch as (search: object) => object
    expect(queue({ feito: 'reprocessado', resolvidos: 2, restam: 0 })).toEqual({
      feito: 'reprocessado',
      erro: undefined,
      resolvidos: 2,
      restam: 0,
    })
    expect(queue({ erro: 'sem-imdb', resolvidos: 1.5 })).toEqual({
      feito: undefined,
      erro: 'sem-imdb',
      resolvidos: undefined,
      restam: undefined,
    })
  })
})

describe('the Pessoas routes', () => {
  it('keeps only a notice or a reason the page knows in the query', () => {
    const person = Person.options.validateSearch as (search: object) => object
    expect(person({ feito: 'gravado', erro: 'alvo' })).toEqual({
      feito: 'gravado',
      erro: 'alvo',
    })
    expect(person({ feito: '<b>', erro: 'x' })).toEqual({
      feito: undefined,
      erro: undefined,
    })
    const list = List.options.validateSearch as (search: object) => object
    expect(list({ erro: 'pessoa' })).toEqual({ erro: 'pessoa' })
    expect(list({ erro: 'x', nome: 3 })).toEqual({ erro: undefined })
    // A refused create comes back with what was typed, strings only.
    expect(
      list({
        erro: 'existe',
        nome: 'Iara',
        apelidos: 'ia',
        dono: 'sim',
        email: 'iara@example.org',
      }),
    ).toEqual({
      erro: 'existe',
      nome: 'Iara',
      apelidos: 'ia',
      dono: 'sim',
      email: 'iara@example.org',
    })
    expect(person({ feito: 'criada' })).toEqual({
      feito: 'criada',
      erro: undefined,
    })
  })
})

describe('the rating screen routes', () => {
  it('keeps only a count, a reason, a search and a film the page knows in the query', () => {
    const search = Screen.options.validateSearch as (search: object) => object
    expect(
      search({
        feito: '3',
        erro: 'alvo',
        buscar: ' mare ',
        filme: 'tt9000102',
      }),
    ).toEqual({ feito: 3, erro: 'alvo', buscar: 'mare', filme: 'tt9000102' })
    expect(search({ feito: 'x', erro: 'x', filme: 'Q1' })).toEqual({
      feito: undefined,
      erro: undefined,
      buscar: undefined,
      filme: undefined,
    })
  })

  it('sends Dar notas with no film nor search to the rating mode (#1508)', () => {
    const beforeLoad = Screen.options.beforeLoad as (ctx: {
      search: Record<string, unknown>
    }) => unknown
    const target = (search: Record<string, unknown>) => {
      try {
        beforeLoad({ search })
      } catch (thrown) {
        if (isRedirect(thrown)) return thrown.options.href
        throw thrown
      }
      return null
    }
    expect(target({})).toBe('/galeria/avaliar')
    expect(target({ feito: 2 })).toBe('/galeria/avaliar?feito=2')
    expect(target({ filme: 'tt9000102' })).toBeNull()
    expect(target({ buscar: 'mare' })).toBeNull()
  })
})
