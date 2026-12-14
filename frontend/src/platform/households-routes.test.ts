import { expect, it } from 'vite-plus/test'
import { Route as Household } from '#/routes/_owner/casas/$casa'
import { Route as List } from '#/routes/_owner/casas/index'
import { Route as New } from '#/routes/_owner/casas/nova'

type Search = (search: object) => object

it('keep only a notice or a reason the page knows in the query', () => {
  const list = List.options.validateSearch as Search
  expect(list({ feito: 'excluida', erro: 'casa' })).toEqual({
    feito: 'excluida',
    erro: 'casa',
  })
  expect(list({ feito: 'x', erro: '<b>' })).toEqual({
    feito: undefined,
    erro: undefined,
  })
  const create = New.options.validateSearch as Search
  expect(create({ erro: 'nome-longo', nome: 'Praia' })).toEqual({
    erro: 'nome-longo',
    nome: 'Praia',
  })
  expect(create({ erro: 'x', nome: 3 })).toEqual({
    erro: undefined,
    nome: undefined,
  })
  const page = Household.options.validateSearch as Search
  expect(page({ feito: 'posta', erro: 'ultimo-dono' })).toEqual({
    feito: 'posta',
    erro: 'ultimo-dono',
  })
})
