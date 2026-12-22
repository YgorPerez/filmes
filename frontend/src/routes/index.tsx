import { createFileRoute } from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect } from 'react'
import { readHomeLanding } from '#/content/sessions'
import {
  readShowDone,
  showSearch,
  type ShowSearch,
} from '#/content/person-action'
import { ROW_PAGE } from '#/content/paths'
import { readHomeShelves, readShelfPage } from '#/content/gallery'
import { nameSearch, readProblemParam } from '#/content/person-action'
import { PENDING_FEEDBACK_PATH } from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { adminPushAlert } from '#/content/push-alert'
import { ownerQuery } from '#/content/owner'
import { SITE } from '#/ui/link-preview'
import { Home } from '#/ui/home'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { PageSkeleton } from '#/ui/page-skeleton'

const GuideName = import.meta.env.SSR
  ? (await import('#/ui/people')).GuideName
  : lazy(async () => ({
      default: (await import('#/ui/people')).GuideName,
    }))

type HomeShelves = Awaited<ReturnType<typeof readHomeShelves>>

/** Where the shelves she last saw are kept: under the Dono's key, so that
 * whatever drops her (a mutation) drops them. */
const shelvesKey = (person: string) => [
  ...ownerQuery.queryKey,
  person,
  'shelves',
]

/** Keeps `shelves` once they arrive, also after she left the page, and
 * gives the ones kept before. Only an effect writes: the server keeps none. */
function useLastShelves(
  client: QueryClient,
  person: string,
  shelves: Promise<HomeShelves> | HomeShelves | undefined,
) {
  useEffect(() => {
    if (!shelves) return
    // An entry a mutation dropped meanwhile stays dropped: late shelves only
    // reach this one.
    const kept = client.getQueryCache().build<HomeShelves>(client, {
      queryKey: shelvesKey(person),
      gcTime: Infinity,
    })
    void Promise.resolve(shelves).then((came) => {
      if (!came.failed) kept.setData(came)
    })
  }, [client, person, shelves])
  return client.getQueryData<HomeShelves>(shelvesKey(person))
}

// A visitor's Hoje is its own chunk: a Dono's never loads it (#2063).
const VisitorHome = import.meta.env.SSR
  ? (await import('#/ui/visitor-home')).VisitorHome
  : lazy(async () => ({
      default: (await import('#/ui/visitor-home')).VisitorHome,
    }))

// Hoje, the home. An open page (#2063, map #2059): out of the Dono gate, a visitor reads a Hoje without taste (the
// invitation to Entrar, Nos cinemas, the Catálogo's most voted films by genre) in the outside shell, and her page may
// be kept 10 minutes (`openPageHeaders`); its preview is the site's, titled "Finder". A Dono reads her Hoje as before.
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
  loaderDeps: ({ search }) => ({ now: search.prateleiras === 'agora' }),
  loader: async ({ deps, context: { owner, queryClient } }) => {
    if (!owner) return visitorLanding()
    // A reread that fails keeps the ones she had (#2877).
    const shelves = readHomeShelves()
      .catch((): HomeShelves => ({ failed: true, shelves: [] }))
      .then((came) =>
        came.failed
          ? (queryClient.getQueryData<HomeShelves>(shelvesKey(owner.person)) ??
            came)
          : came,
      )
    const [landing, alert] = await Promise.all([
      readHomeLanding(),
      adminPushAlert(owner, queryClient),
    ])
    return {
      visitor: null,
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
          <VisitorHome shelves={data.visitor} />
        </Suspense>
      )}
    </OpenPage>
  )
}

function HomePage() {
  const data = Route.useLoaderData()
  const { owner, queryClient } = Route.useRouteContext()
  const search = Route.useSearch()
  const lastShelves = useLastShelves(
    queryClient,
    owner?.person ?? '',
    data.visitor === null ? data.shelves : undefined,
  )
  if (data.visitor !== null || !owner) return null
  const { home, shows, shelves, unfinished, fractions } = data
  // Hoje's landing is the home, and its end lists what lives under the
  // tab besides it (#987), `toTell` among them.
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
      loadShelf={loadShelf}
      shows={shows}
      unfinished={unfinished}
      fractions={fractions}
      showDone={readShowDone(search)}
      toTell={PENDING_FEEDBACK_PATH}
    />
  )
}

/** A page of a shelf's row as it nears its end (#1479). */
const loadShelf = (slug: string, cursor: number) =>
  readShelfPage({ data: { slug, cursor, size: ROW_PAGE } })
