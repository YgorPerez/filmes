import { describe, expect, it } from 'vite-plus/test'
import { Route as Household } from '#/routes/_owner/casas/$casa'
import { Route as List } from '#/routes/casas/$casa/lista'
import { Route as LinkList } from '#/routes/participar/lista'

type Post<Ctx> = { POST: (ctx: Ctx) => Promise<Response> }

describe('the Lista da Casa routes (#502)', () => {
  it('keep the list’s notice and search in the Casa page’s query', () => {
    const page = Household.options.validateSearch as (s: object) => object
    expect(page({ lista: 'posto', buscar: ' jardim ' })).toMatchObject({
      lista: 'posto',
      buscar: 'jardim',
    })
    expect(page({ lista: '<b>', buscar: '' })).toMatchObject({
      lista: undefined,
      buscar: undefined,
    })
  })

  it('send a Dono form with no session to the login', async () => {
    const handlers = List.options.server?.handlers as Post<{
      request: Request
      params: { casa: string }
    }>
    const done = await handlers.POST({
      request: new Request('http://localhost/casas/x/lista', {
        method: 'POST',
        body: new FormData(),
      }),
      params: { casa: 'x' },
    })
    expect(done.headers.get('Location')).toBe('/entrar')
  })

  it('refuse a link’s form from another site', async () => {
    const handlers = LinkList.options.server?.handlers as Post<{
      request: Request
    }>
    const done = await handlers.POST({
      request: new Request('http://localhost/participar/lista', {
        method: 'POST',
        headers: { origin: 'https://mal.example' },
        body: new FormData(),
      }),
    })
    expect(done.status).toBe(403)
  })
})
