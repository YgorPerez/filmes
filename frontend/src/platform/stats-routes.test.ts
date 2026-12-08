// The Estatísticas' and the Retrospectiva's routes (#620–#629, map #586)
// before the engine: what they keep of the address, a path that is no
// year or no group is the 404, the Perfil's pages are never indexed and
// her Retrospectiva's link preview is its share image.
import { expect, it } from 'vite-plus/test'
import { Route as HouseholdReview } from '#/routes/_owner/casas/$casa/retrospectiva/$ano'
import { Route as GroupStats } from '#/routes/_owner/estatisticas/grupo'
import { Route as GroupReview } from '#/routes/_owner/estatisticas/retrospectiva/$ano'
import { Route as Stats } from '#/routes/_owner/pessoas/$pessoa/estatisticas'
import { Route as Review } from '#/routes/_owner/pessoas/$pessoa/retrospectiva/$ano'
import { Route as PublicStats } from '#/routes/u/$handle/estatisticas'
import { Route as PublicImage } from '#/routes/u/$handle/retrospectiva/$ano/imagem[.]png'
import { Route as PublicReview } from '#/routes/u/$handle/retrospectiva/$ano/index'

type Search = (search: object) => object
type Deps = (input: { search: object }) => object
type Loader = (input: { params: object; deps?: object }) => Promise<unknown>
type Head = (input: { loaderData?: object; params: object }) => {
  meta: object[]
}

const search = (route: { options: object }) =>
  (route.options as { validateSearch: Search }).validateSearch
const deps = (route: { options: object }) =>
  (route.options as { loaderDeps: Deps }).loaderDeps
const loader = (route: { options: object }) =>
  (route.options as { loader: Loader }).loader
const head = (route: { options: object }) =>
  (route.options as { head: Head }).head

const notFound = { isNotFound: true }

it('keeps a year and a kind of the Estatísticas’ address', () => {
  for (const route of [Stats, PublicStats]) {
    expect(search(route)({ ano: '2025', tipo: 'series' })).toEqual({
      ano: 2025,
      tipo: 'series',
    })
    expect(search(route)({ ano: 'x' })).toEqual({
      ano: undefined,
      tipo: undefined,
    })
  }
  // Her own page reads only the sections of the tab's kind (#1085).
  expect(deps(Stats)({ search: { ano: 2025, tipo: 'series' } })).toEqual({
    year: 2025,
    kind: 'shows',
  })
  expect(deps(Stats)({ search: {} })).toEqual({ year: null, kind: 'films' })
  expect(deps(PublicStats)({ search: { ano: 2025 } })).toEqual({ year: 2025 })
  expect(deps(PublicStats)({ search: {} })).toEqual({ year: null })
  expect(search(Review)({ tipo: 'tudo' })).toEqual({ tipo: 'tudo' })
  expect(search(PublicReview)({})).toEqual({ tipo: undefined })
})

it('keeps the group’s slugs, each once', () => {
  for (const route of [GroupStats, GroupReview]) {
    expect(search(route)({ p: 'bruno,iara,bruno' })).toEqual({
      p: 'bruno,iara',
    })
    expect(deps(route)({ search: { p: 'bruno,iara' } })).toEqual({
      people: ['bruno', 'iara'],
    })
  }
})

it('is the 404 for a path that is no year, or a group of no one', async () => {
  for (const route of [Review, HouseholdReview, PublicReview])
    await expect(
      loader(route)({
        params: { pessoa: 'bruno', casa: 'c', handle: 'ana', ano: 'tudo' },
      }),
    ).rejects.toMatchObject(notFound)
  await expect(
    loader(GroupReview)({ params: { ano: '2025' }, deps: { people: [] } }),
  ).rejects.toMatchObject(notFound)
  await expect(
    loader(GroupReview)({ params: { ano: '25' }, deps: { people: ['bruno'] } }),
  ).rejects.toMatchObject(notFound)
  await expect(
    loader(GroupStats)({ params: {}, deps: { people: [] } }),
  ).rejects.toMatchObject(notFound)
})

it('draws no image for a path that is no year', async () => {
  const { GET: get } = (
    PublicImage.options.server as {
      handlers: {
        GET: (input: { request: Request; params: object }) => Promise<Response>
      }
    }
  ).handlers
  const response = await get({
    request: new Request('https://x/u/ana/retrospectiva/tudo/imagem.png'),
    params: { handle: 'ana', ano: 'tudo' },
  })
  expect(response.status).toBe(404)
})

it('never indexes her Estatísticas and Retrospectiva', () => {
  expect(head(PublicStats)({ params: {} }).meta).toEqual([
    { name: 'robots', content: 'noindex' },
  ])
  expect(
    head(PublicReview)({
      params: { handle: 'ana' },
      loaderData: {
        origin: null,
        page: { review: { name: 'Ana', year: 2025 } },
      },
    }).meta,
  ).toEqual([{ name: 'robots', content: 'noindex' }])
})

it('previews her Retrospectiva with its share image', () => {
  const { meta } = head(PublicReview)({
    params: { handle: 'ana' },
    loaderData: {
      origin: 'https://cinema.example',
      page: { review: { name: 'Ana', year: 2025 } },
    },
  })
  expect(meta).toContainEqual({ name: 'robots', content: 'noindex' })
  expect(meta).toContainEqual({
    property: 'og:title',
    content: 'Retrospectiva de 2025 de Ana',
  })
  expect(meta).toContainEqual({
    property: 'og:image',
    content: 'https://cinema.example/u/ana/retrospectiva/2025/imagem.png',
  })
})
