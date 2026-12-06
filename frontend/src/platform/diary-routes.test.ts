import { describe, expect, it } from 'vite-plus/test'
import { Route as Send } from '#/routes/diario/enviar'
import { Route as Screen } from '#/routes/_owner/diario/index'

describe('the Diário routes', () => {
  // An old `?pagina=` is dropped: the list opens at the first page (#895).
  it('keeps only what the page knows in the query', () => {
    const search = Screen.options.validateSearch as (search: object) => object
    expect(
      search({
        feito: 'editado',
        erro: 'alvo',
        buscar: ' farol ',
        filme: 'tt9000101',
        editar: '2026-11-20-1',
        pagina: '2',
      }),
    ).toEqual({
      feito: 'editado',
      erro: 'alvo',
      buscar: 'farol',
      filme: 'tt9000101',
      editar: '2026-11-20-1',
    })
    expect(
      search({
        feito: 'x',
        erro: 'x',
        filme: 'Q1',
        editar: '../a',
        pagina: '0',
      }),
    ).toEqual({
      feito: undefined,
      erro: undefined,
      buscar: undefined,
      filme: undefined,
      editar: undefined,
    })
  })

  it('sends a post with no Dono session to the login', async () => {
    const handlers = Send.options.server?.handlers as {
      POST: (ctx: { request: Request }) => Promise<Response>
    }
    const response = await handlers.POST({
      request: new Request('http://localhost/diario/enviar', {
        method: 'POST',
        body: new FormData(),
      }),
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/entrar')
  })
})
