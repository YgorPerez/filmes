import { castTitle } from '@filmes/finder/cast-address'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { readTitleBundle } from '#/content/film-page'
import { loginBack } from '#/content/paths'
import { CastPage } from '#/ui/cast-page'
import { pendingShape } from '#/ui/page-pending'

// The title the app opened in Chrome to cast (#4030). The app has no place for
// this address, so Android leaves it in the browser. A site with no receiver
// has no such page.
export const Route = createFileRoute('/_owner/transmitir')({
  validateSearch: (
    search,
  ): Partial<
    Record<'titulo' | 'episodio', string> &
      Record<'temporada' | 'numero' | 'ponto', number>
  > => {
    const title = castTitle(search)
    if (!title) return {}
    const { film, episodeId, season, episode, position } = title
    return {
      titulo: film,
      ...(episodeId !== undefined && {
        episodio: episodeId,
        temporada: season,
        numero: episode,
      }),
      ...(position !== undefined && { ponto: position / 1000 }),
    }
  },
  // Not the point, which leaves the address once the title is cast.
  loaderDeps: ({ search: { titulo } }) => ({ film: titulo }),
  beforeLoad: ({ context: { owner }, location }) => {
    // A Casa's browser has nobody signed in, whose login a cast could end with.
    if (owner.casa)
      throw redirect({
        to: '/entrar',
        search: {
          recusa: undefined,
          conta: undefined,
          voltar: loginBack(location.pathname + location.searchStr),
        },
      })
    if (!owner.cast) throw notFound()
    return { receiver: owner.cast }
  },
  loader: async ({ deps: { film } }) => {
    if (film === undefined) throw notFound()
    const { page } = await readTitleBundle({
      data: { id: film, includeFriends: false },
    })
    if (page === null || page === 'unknown') throw notFound()
    return { page }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: TransmitirPage,
  pendingComponent: pendingShape('person'),
})

function TransmitirPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { owner, receiver } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  const title = castTitle(search)
  return (
    title && (
      <CastPage
        key={[title.film, title.episodeId].join()}
        page={page}
        title={title}
        person={owner.person}
        receiver={receiver}
        sent={() =>
          void navigate({
            search: (now) => ({ ...now, ponto: undefined }),
            replace: true,
          })
        }
      />
    )
  )
}
