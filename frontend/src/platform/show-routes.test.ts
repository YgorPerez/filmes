import { expect, it } from 'vite-plus/test'
import { Route as Home } from '#/routes/_owner/index'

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
