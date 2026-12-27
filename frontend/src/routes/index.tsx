import { homeTimeZone } from '@filmes/finder/home-sessions'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useEffect } from 'react'
import { readHomeLanding } from '#/content/sessions'
import { readShowDone } from '#/content/show-done'
import { showSearch, type ShowSearch } from '#/content/show-search'
import { nameSearch, readProblemParam } from '#/content/person-search'
import { ROW_PAGE } from '#/content/paths'
import { readHomeShelves, readShelfPage } from '#/content/home-shelves'
import { openPageHeaders } from '#/content/open-page'
import { adminPushAlert } from '#/content/push-alert'
import { SITE } from '#/ui/link-preview'
import { Home } from '#/ui/home'
import {
  homeSends,
  keptShelves,
  useLastShelves,
  useTimelyShelves,
} from '#/ui/last-shelves'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { PageSkeleton } from '#/ui/page-skeleton'
import { shelfRowQuery } from '#/ui/shelf-row-query'

const GuideName = import.meta.env.SSR
  ? (await import('#/ui/people')).GuideName
  : lazy(async () => ({
      default: (await import('#/ui/people')).GuideName,
    }))

// A visitor's Hoje is its own chunk: a Dono's never loads it (#2063).
const VisitorHome = import.meta.env.SSR
  ? (await import('#/ui/visitor-home')).VisitorHome
  : lazy(async () => ({
      default: (await import('#/ui/visitor-home')).VisitorHome,
    }))

// Hoje, the home. An open page (#2063, map #2059): out of the Dono gate, a visitor reads a Hoje without taste (a
// title's art with the invitation to Entrar, an example of the Cartaz, Nos cinemas, the Catálogo's most voted films by
// genre, #2989) in the outside shell, and her page may be kept 10 minutes (`openPageHeaders`); its preview is the
// site's, titled "Finder". A Dono reads her Hoje as before.
export const Route = createFileRoute('/')({
  // What the last marking of a show did (#520), and what the guide's name
  // form did (#926).
  validateSearch: (
    search: Record<string, unknown>,
  ): ShowSearch & {
    prateleiras?: 'agora'
  } & ReturnType<typeof nameSearch> => ({
    ...showSearch(search),
    prateleiras: search.prateleiras === 'agora' ? 'agora' : undefined,
    ...nameSearch(search),
  }),
  // The shelves are not awaited: the counter renders first, and they
  // stream in when the engine has ranked them (#654). The retry after
  // none came, `?prateleiras=agora`, waits for them (#1280).
  // Keep the SSR match independent of the browser zone. Shelf keys include it.
  gcTime: 0,
  loaderDeps: ({ search }) => ({
    now: search.prateleiras === 'agora',
  }),
  loader: async ({ deps, context: { owner, queryClient } }) => {
    if (!owner) return visitorLanding()
    // A Casa's browser starts at the Casa's page of who watches (#3679).
    if (owner.casa) throw redirect({ href: owner.casa, reloadDocument: true })
    // A reread that fails keeps the ones she had (#2877).
    const timeZone = homeTimeZone()
    const shelves = readHomeShelves({ data: timeZone })
      .catch(() => ({ failed: true, shelves: [] }))
      .then((came) =>
        came.failed ? (keptShelves(queryClient, owner.person) ?? came) : came,
      )
    const [landing, alert] = await Promise.all([
      readHomeLanding(),
      adminPushAlert(owner, queryClient),
    ])
    return {
      visitor: null,
      timeZone,
      alert,
      ...landing,
      shelves: deps.now ? await shelves : shelves,
    }
  },
  head: () => ({ meta: [{ property: 'og:title', content: SITE.name }] }),
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: HomeRoute,
  pendingComponent: OpenPagePending,
  errorComponent: OpenPageFailed,
})

/** A visitor's rows, read on her way in alone. */
async function visitorLanding() {
  const { readVisitorHome } = await import('#/content/visitor-home')
  return { visitor: await readVisitorHome(), alert: null }
}

function HomeRoute() {
  const data = Route.useLoaderData()
  return (
    <OpenPage alert={data.alert}>
      {data.visitor === null ? (
        <HomePage />
      ) : (
        <Suspense fallback={<PageSkeleton shape="home" />}>
          <VisitorHome home={data.visitor} />
        </Suspense>
      )}
    </OpenPage>
  )
}

function HomePage() {
  const data = Route.useLoaderData()
  const { owner, queryClient } = Route.useRouteContext()
  const search = Route.useSearch()
  const router = useRouter()
  const timeZone = data.visitor === null ? data.timeZone : undefined
  // The initial request ran on the server, before the browser could tell us its zone.
  useEffect(() => {
    if (timeZone && timeZone !== homeTimeZone()) void router.invalidate()
  }, [router, timeZone])
  const coming = data.visitor === null ? data.shelves : undefined
  const lastShelves = useLastShelves(
    queryClient,
    owner?.person ?? '',
    timeZone === homeTimeZone() ? coming : undefined,
  )
  const shelves = useTimelyShelves(coming)
  if (data.visitor !== null || !owner) return null
  const { home, shows, unfinished, fractions } = data
  return (
    <Home
      name={
        <Suspense fallback={null}>
          <GuideName
            slug={owner.person}
            name={owner.name}
            notice={search.feito}
            refusal={search.erro}
            problem={readProblemParam(search.campo)}
          />
        </Suspense>
      }
      home={home}
      shelves={shelves}
      lastShelves={lastShelves}
      sends={homeSends(queryClient, owner.person)}
      rowOf={(shelf) => shelfRowQuery(owner.person, shelf, readRow)}
      shows={shows}
      unfinished={unfinished}
      fractions={fractions}
      showDone={readShowDone(search)}
    />
  )
}

/** A page of a shelf's row as it nears its end (#1479). */
const readRow = (slug: string, cursor: number) =>
  readShelfPage({ data: { slug, cursor, size: ROW_PAGE } })
