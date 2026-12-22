import { createFileRoute, redirect } from '@tanstack/react-router'
import { readReleases, readReleasesPreview } from '#/content/gallery'
import {
  releasesAskForAPessoa,
  releasesSearch,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { adminPushAlert } from '#/content/push-alert'
import { arrivalsTab } from '#/ui/social-queries'
import { FilmSheetHost } from '#/ui/gallery'
import { postSeen, postWatchlist } from '#/ui/gallery-query'
import { Releases } from '#/ui/shelf-page'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { previewHead } from '#/ui/route-head'

// The Lançamentos (#641): Nos cinemas and Chegando by popularity, by date or, with
// `?ordem=nota`, by the Dono's Nota prevista, with the filters of #1543 in
// the address; a tab of Explorar (#1478).
//
// An open page (#2062, map #2059): out of the Dono gate, a visitor reads
// them by popularity or by date, with the genres, in the outside shell
// (`OpenPage`), and her page may be kept 10 minutes (`openPageHeaders`).
// A Dono reads them as before.
//
// Its link preview (#2065), built in the loader as a visitor reads the page,
// on the server only: a bot runs no JavaScript, and a change of filters in
// the browser asks nothing more.
export const Route = createFileRoute('/lancamentos')({
  // The popularity order and a filter off are the bare address.
  validateSearch: (search): ReleasesSearch => releasesSearch(search),
  loaderDeps: ({ search }) => ({ search }),
  beforeLoad: ({ context: { owner }, search }) => {
    // A visitor's address says only what she reads (`visitorReleasesSearch`).
    if (!owner && releasesAskForAPessoa(search))
      throw redirect({
        to: '/lancamentos',
        search: visitorReleasesSearch(search),
        replace: true,
      })
  },
  loader: async ({ deps, context: { owner, queryClient } }) => {
    const preview = import.meta.env.SSR
      ? readReleasesPreview({ data: deps.search }).catch(() => [])
      : []
    const [page, arrivals, alert, meta] = await Promise.all([
      readReleases({ data: deps.search }),
      owner !== null && arrivalsTab(queryClient),
      adminPushAlert(owner, queryClient),
      preview,
    ])
    return { page, arrivals, alert, meta }
  },
  head: previewHead,
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: ReleasesRoute,
  pendingComponent: OpenPagePending,
  errorComponent: OpenPageFailed,
})

function ReleasesRoute() {
  const { page, arrivals, alert } = Route.useLoaderData()
  const person = Route.useRouteContext().owner?.person
  const navigate = Route.useNavigate()
  const go = (next: ReleasesSearch) => {
    void navigate({ search: next })
  }
  return (
    <OpenPage alert={alert}>
      <FilmSheetHost
        sendSeen={postSeen(person)}
        sendWatchlist={postWatchlist(person)}
      >
        <Releases
          page={page}
          search={Route.useSearch()}
          arrivals={arrivals}
          onSearch={go}
        />
      </FilmSheetHost>
    </OpenPage>
  )
}
