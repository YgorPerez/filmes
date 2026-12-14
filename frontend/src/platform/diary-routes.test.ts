import { describe, expect, it } from 'vite-plus/test'
import { Route as Send } from '#/routes/diario/enviar'
import { Route as Screen } from '#/routes/_owner/diario/index'

describe('the Diário routes', () => {
  // The Diário gave way to the Histórico (#1743): its old address opens
  // `/historico`, and `?filme=` the film's page, where a Nota is a watch.
  it('sends an old /diario link to the Histórico or the film', () => {
    const where = (search: object) => {
      try {
        ;(Screen.options.beforeLoad as (ctx: object) => void)({ search })
      } catch (thrown) {
        const answer = thrown as {
          options: { href: string; statusCode: number }
        }
        return [answer.options.href, answer.options.statusCode]
      }
      return null
    }
    expect(where({})).toEqual(['/historico', 301])
    expect(where({ filme: 'tt9000101' })).toEqual([
      '/filme/tt9000101#sua-nota',
      301,
    ])
    expect(where({ filme: 'Q1' })).toEqual(['/historico', 301])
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
