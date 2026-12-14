import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { readHomeLanding } from '#/content/sessions'
import {
  readShowDone,
  showSearch,
  type ShowSearch,
} from '#/content/show-progress'
import { ROW_PAGE } from '#/content/shelf-address'
import { readHomeShelves, readShelfPage } from '#/content/shelves'
import { isStremioAnswer, type StremioAnswer } from '#/content/stremio'
import { nameSearch, readProblemParam } from '#/content/person-action'
import { PENDING_FEEDBACK_PATH } from '#/content/session-paths'
import { Home } from '#/ui/home'
import { pendingShape } from '#/ui/page-pending'

const GuideName = import.meta.env.SSR
  ? (await import('#/ui/person-name')).GuideName
  : lazy(async () => ({
      default: (await import('#/ui/person-name')).GuideName,
    }))

const StremioReminder = import.meta.env.SSR
  ? (await import('#/ui/stremio')).StremioReminder
  : lazy(async () => ({
      default: (await import('#/ui/stremio')).StremioReminder,
    }))

export const Route = createFileRoute('/_owner/')({
  // What a Pergunta do Stremio's answer did (#698), and what the last
  // marking of a show did (#520).
  // And what the guide's name form did (#926).
  validateSearch: (
    search: Record<string, unknown>,
  ): ShowSearch & {
    stremio?: StremioAnswer
    prateleiras?: 'agora'
  } & ReturnType<typeof nameSearch> => ({
    ...showSearch(search),
    prateleiras: search.prateleiras === 'agora' ? 'agora' : undefined,
    stremio: isStremioAnswer(search.stremio) ? search.stremio : undefined,
    ...nameSearch(search),
  }),
  // The shelves are not awaited: the counter renders first, and they
  // stream in when the engine has ranked them (#654). A browser without
  // the script never takes them streamed, so `?prateleiras=agora` (the
  // skeleton's <noscript> link) waits for them (#1280).
  loaderDeps: ({ search }) => ({ now: search.prateleiras === 'agora' }),
  loader: async ({ deps }) => {
    const shelves = readHomeShelves()
    void shelves.catch(() => undefined)
    const landing = await readHomeLanding()
    return { ...landing, shelves: deps.now ? await shelves : shelves }
  },
  component: HomePage,
  pendingComponent: pendingShape('home'),
})

function HomePage() {
  const { home, stremio, shows, shelves } = Route.useLoaderData()
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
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
      loadShelf={loadShelf}
      shows={shows}
      showDone={readShowDone(search)}
      reminder={
        (stremio.list.length > 0 || search.stremio !== undefined) && (
          <Suspense fallback={null}>
            <StremioReminder
              slug={home.person}
              questions={stremio}
              answer={search.stremio}
            />
          </Suspense>
        )
      }
      toTell={PENDING_FEEDBACK_PATH}
    />
  )
}

/** A page of a shelf's row as it nears its end (#1479). */
const loadShelf = (slug: string, cursor: number) =>
  readShelfPage({ data: { slug, cursor, size: ROW_PAGE } })
