import { createFileRoute, redirect } from '@tanstack/react-router'
import { readReleases } from '#/content/gallery'
import {
  releasesAskForAPessoa,
  releasesSearch,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { adminPushAlert } from '#/content/push-alert'
import { arrivalsTab } from '#/ui/social-queries'
import { Releases } from '#/ui/shelf-page'
import { OpenPage, OpenPagePending } from '#/ui/open-page'

// The Lançamentos (#641): Nos cinemas and Chegando by popularity, by date or, with
// `?ordem=nota`, by the Dono's Nota prevista, with the filters of #1543 in
// the address; a tab of Explorar (#1478).
//
// An open page (#2062, map #2059): out of the Dono gate, a visitor reads
// them by popularity or by date, with the genres, in the outside shell
// (`OpenPage`), and her page may be kept 10 minutes (`openPageHeaders`).
// A Dono reads them as before.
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
    const [page, arrivals, alert] = await Promise.all([
      readReleases({ data: deps.search }),
      owner !== null && arrivalsTab(queryClient),
      adminPushAlert(owner, queryClient),
    ])
    return { page, arrivals, alert }
  },
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: ReleasesRoute,
  pendingComponent: OpenPagePending,
})

function ReleasesRoute() {
  const { page, arrivals, alert } = Route.useLoaderData()
  const navigate = Route.useNavigate()
  const go = (next: ReleasesSearch) => {
    void navigate({ search: next })
  }
  return (
    <OpenPage alert={alert}>
      <Releases
        page={page}
        search={Route.useSearch()}
        arrivals={arrivals}
        onSearch={go}
      />
    </OpenPage>
  )
}
