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
import { Home } from '#/ui/home'
import { StremioReminder } from '#/ui/stremio'

export const Route = createFileRoute('/_owner/')({
  // What a Pergunta do Stremio's answer did (#698), and what the last
  // marking of a show did (#520).
  validateSearch: (
    search: Record<string, unknown>,
  ): ShowSearch & { stremio?: StremioAnswer } => ({
    ...showSearch(search),
    stremio: isStremioAnswer(search.stremio) ? search.stremio : undefined,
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
})

function HomePage() {
  const { home, stremio, shows, shelves } = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    <Home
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
  )
}
