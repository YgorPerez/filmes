import { describe, expect, it } from 'vite-plus/test'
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
})
