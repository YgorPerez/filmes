import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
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
import { SITE } from '#/ui/link-preview'
import { Home } from '#/ui/home'
import { keptShelves, listFromHome, useLastShelves } from '#/ui/last-shelves'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { PageSkeleton } from '#/ui/page-skeleton'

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
      list={listFromHome(queryClient, owner.person)}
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
