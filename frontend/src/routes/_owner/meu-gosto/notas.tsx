import { createFileRoute, redirect } from '@tanstack/react-router'
import { ratingModeHref } from '#/content/gallery-search'
import { filmParam, searchFor, searchParam } from '#/content/catalog-search'
import { isRatingRefusal, writtenCount } from '#/content/gallery-search'
import { readFilmCard, readMyRatings, readRatingQueue } from '#/content/people'
import { RatingScreen } from '#/ui/ratings'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/meu-gosto/notas')({
  validateSearch: (search) => ({
    feito: writtenCount(search.feito),
    erro: isRatingRefusal(search.erro) ? search.erro : undefined,
    buscar: searchParam(search.buscar),
    filme: filmParam(search.filme),
  }),
  loaderDeps: ({ search }) => ({ buscar: search.buscar, filme: search.filme }),
  // Dar notas is Explorar in rating mode (#1508): only a film to rate
  // again ("Mudar" on Meu gosto) or a search of what she rated stays here.
  beforeLoad: ({ search }) => {
    if (search.filme !== undefined || search.buscar !== undefined) return
    throw redirect({
      href: ratingModeHref(
        search.feito === undefined ? {} : { feito: search.feito },
      ),
    })
  },
  loader: async ({ deps }) => {
    const [queue, search, picked] = await Promise.all([
      readRatingQueue(),
      searchFor(deps.buscar, 'titles'),
      // "Mudar" on Meu gosto opens a film no search found (#274).
      deps.filme ? readFilmCard({ data: { id: deps.filme } }) : null,
    ])
    const found = search && 'found' in search ? search.found.films : []
    const ids = [...found.map((f) => f.id), ...(deps.filme ? [deps.filme] : [])]
    // Her Notas of those films: "sua nota 9" before she rates one again.
    const rated = ids.length > 0 ? await readMyRatings({ data: { ids } }) : {}
    return { queue, search, picked, rated }
  },
  component: RatingRoute,
  pendingComponent: pendingShape('list'),
})

/** The card of the film on screen, asked as it comes up. */
const loadCard = (id: string) => readFilmCard({ data: { id } })

/** Her Notas of the films the live search finds (#923). */
const loadRatings = (ids: readonly string[]) =>
  readMyRatings({ data: { ids: [...ids] } })

function RatingRoute() {
  const { feito, erro, filme } = Route.useSearch()
  const { queue, search, picked, rated } = Route.useLoaderData()
  return (
    <RatingScreen
      queue={queue}
      search={search}
      film={filme}
      picked={picked}
      rated={rated}
      written={feito}
      refusal={erro}
      loadCard={loadCard}
      loadRatings={loadRatings}
    />
  )
}
