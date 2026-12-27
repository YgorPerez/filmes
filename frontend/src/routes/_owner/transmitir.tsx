import { castTitle } from '@filmes/finder/cast-address'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { useCallback } from 'react'
import { readTitleBundle } from '#/content/film-page'
import { loginBack } from '#/content/paths'
import { CastPage } from '#/ui/cast-page'
import { pendingShape } from '#/ui/page-pending'

// The title the app opened in Chrome to cast (#4030). The app has no place for
// this address, so Android leaves it in the browser. A site with no receiver
// has no such page. The loader reads the address (`castTitle`): it comes with
// the page, and this file with every page.
export const Route = createFileRoute('/_owner/transmitir')({
  validateSearch: (search: Record<string, unknown>) => search,
  // Not the point, which leaves the address once the title is cast.
  loaderDeps: ({ search }) => ({ ...search, ponto: undefined }),
  loader: async ({ context: { owner }, deps, location }) => {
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
    const title = castTitle(deps)
    if (!owner.cast || !title) throw notFound()
    const { page } = await readTitleBundle({
      data: { id: title.film, includeFriends: false },
    })
    if (page === null || page === 'unknown') throw notFound()
    return { page, receiver: owner.cast }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: TransmitirPage,
  pendingComponent: pendingShape('person'),
})

/** Takes the point off the address. */
function useNoPoint() {
  const navigate = Route.useNavigate()
  return useCallback(() => {
    void navigate({
      search: (now) => ({ ...now, ponto: undefined }),
      replace: true,
    })
  }, [navigate])
}

function TransmitirPage() {
  const search = Route.useSearch()
  const sent = useNoPoint()
  const { owner } = Route.useRouteContext()
  const { page, receiver } = Route.useLoaderData()
  const title = castTitle(search)
  return (
    title && (
      <CastPage
        key={[title.film, title.episodeId].join()}
        page={page}
        title={title}
        person={owner.person}
        receiver={receiver}
        sent={sent}
      />
    )
  )
}
