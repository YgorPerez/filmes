import { describe, expect, it } from 'vite-plus/test'
import { doneOf, importsSearch } from '#/content/imports-search'
import { Route as Queue } from '#/routes/_owner/meu-gosto/fila'
import { Route as Person } from '#/routes/_owner/pessoas/$pessoa/importar'

describe('the Imports routes', () => {
  it('keep only a notice, a reason or a count the page knows', () => {
    const person = Person.options.validateSearch as (search: object) => object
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
