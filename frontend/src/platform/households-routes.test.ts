import { describe, expect, it } from 'vite-plus/test'
import { Route as Action } from '#/routes/casas/$casa/acao'
import { Route as Create } from '#/routes/casas/nova/enviar'
import { Route as Household } from '#/routes/_owner/casas/$casa'
import { Route as List } from '#/routes/_owner/casas/index'
import { Route as New } from '#/routes/_owner/casas/nova'

type Search = (search: object) => object
type Post<Ctx> = { POST: (ctx: Ctx) => Promise<Response> }

describe('the Casa routes', () => {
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

  it('send a form with no Dono session to the login', async () => {
    const body = () => ({ method: 'POST', body: new FormData() })
    const createHandlers = Create.options.server?.handlers as Post<{
      request: Request
    }>
    const create = createHandlers.POST
    const made = await create({
      request: new Request('http://localhost/casas/nova/enviar', body()),
    })
    expect(made.headers.get('Location')).toBe('/entrar')
    const actHandlers = Action.options.server?.handlers as Post<{
      request: Request
      params: { casa: string }
    }>
    const act = actHandlers.POST
    const acted = await act({
      request: new Request('http://localhost/casas/x/acao', body()),
      params: { casa: 'x' },
    })
    expect(acted.headers.get('Location')).toBe('/entrar')
  })
})
