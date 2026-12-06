// The marking forms of Continuar assistindo (#520) and of the Progresso da
// Casa (#526) post outside `_owner/`: each handler checks the Dono itself.
import { expect, it } from 'vite-plus/test'
import { Route as HouseholdShows } from '#/routes/casas/$casa/series'
import { Route as Home } from '#/routes/_owner/index'
import { Route as Mark } from '#/routes/series/marcar'

type Post<Ctx> = { POST: (ctx: Ctx) => Promise<Response> }

const form = (path: string) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    body: new FormData(),
  })

it('send a marking with no Dono session to the login', async () => {
  const markHandlers = Mark.options.server?.handlers as Post<{
    request: Request
  }>
  const marked = await markHandlers.POST({ request: form('/series/marcar') })
  expect(marked.headers.get('Location')).toBe('/entrar')

  const togetherHandlers = HouseholdShows.options.server?.handlers as Post<{
    request: Request
    params: { casa: string }
  }>
  const watched = await togetherHandlers.POST({
    request: form('/casas/casa-do-bruno/series'),
    params: { casa: 'casa-do-bruno' },
  })
  expect(watched.headers.get('Location')).toBe('/entrar')
})

it('the home keeps what the last marking did in its query', () => {
  const search = Home.options.validateSearch as (search: object) => object
  expect(
    search({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11' }),
  ).toEqual({
    serie: 'tt1',
    resultado: 'marcado',
    marcados: 'tt11',
    stremio: undefined,
  })
})
