import { createFileRoute } from '@tanstack/react-router'
import { readShows } from '#/content/people'
import { readHome } from '#/content/sessions'
import {
  readShowDone,
  showSearch,
  type ShowSearch,
} from '#/content/show-progress'
import { readHomeShelves } from '#/content/shelves'
import { isStremioAnswer, type StremioAnswer } from '#/content/stremio'
import { readStremioQuestions } from '#/content/stremio-page'
import { nameSearch, readProblemParam } from '#/content/person-action'
import { PENDING_FEEDBACK_PATH } from '#/content/session-paths'
import { Home } from '#/ui/home'
import { GuideName } from '#/ui/person-name'
import { StremioReminder } from '#/ui/stremio'
import { pendingShape } from '#/ui/page-skeleton'
import { TodayMore } from '#/ui/tab-landings'

export const Route = createFileRoute('/_owner/')({
  // What a Pergunta do Stremio's answer did (#698), and what the last
  // marking of a show did (#520).
  // And what the guide's name form did (#926).
  validateSearch: (
    search: Record<string, unknown>,
  ): ShowSearch & { stremio?: StremioAnswer } & ReturnType<
      typeof nameSearch
    > => ({
    ...showSearch(search),
    stremio: isStremioAnswer(search.stremio) ? search.stremio : undefined,
    ...nameSearch(search),
  }),
  // The shelves are not awaited: the counter renders first, and they
  // stream in when the engine has ranked them (#654).
  loader: async ({ context }) => {
    const [home, stremio, shows] = await Promise.all([
      readHome(),
      readStremioQuestions(),
      readShows({ data: context.owner.person }),
    ])
    return { home, stremio, shows, shelves: readHomeShelves() }
  },
  component: HomePage,
  pendingComponent: pendingShape('home'),
})

function HomePage() {
  const { home, stremio, shows, shelves } = Route.useLoaderData()
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  // Hoje's landing is the home, and its end lists what lives under the
  // tab besides it (#987).
  return (
    <>
      <Home
        name={
          <GuideName
            slug={owner.person}
            name={owner.name}
            notice={search.feito}
            refusal={search.erro}
            problem={readProblemParam(search.campo)}
          />
        }
        home={home}
        shelves={shelves}
        shows={shows}
        showDone={readShowDone(search)}
        reminder={
          <StremioReminder
            slug={home.person}
            questions={stremio}
            answer={search.stremio}
          />
        }
      />
      <TodayMore toTell={PENDING_FEEDBACK_PATH} />
    </>
  )
}
