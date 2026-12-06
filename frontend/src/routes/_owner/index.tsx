import { createFileRoute } from '@tanstack/react-router'
import { readHome } from '#/content/sessions'
import { readHomeShelves } from '#/content/shelves'
import { isStremioAnswer, type StremioAnswer } from '#/content/stremio'
import { readStremioQuestions } from '#/content/stremio-page'
import { Home } from '#/ui/home'
import { StremioReminder } from '#/ui/stremio'

export const Route = createFileRoute('/_owner/')({
  // What a Pergunta do Stremio's answer did (#698).
  validateSearch: (search: {
    stremio?: unknown
  }): { stremio?: StremioAnswer } => ({
    stremio: isStremioAnswer(search.stremio) ? search.stremio : undefined,
  }),
  // The shelves are not awaited: the counter renders first, and they
  // stream in when the engine has ranked them (#654).
  loader: async () => {
    const [home, stremio] = await Promise.all([
      readHome(),
      readStremioQuestions(),
    ])
    return { home, stremio, shelves: readHomeShelves() }
  },
  component: HomePage,
})

function HomePage() {
  const { home, stremio, shelves } = Route.useLoaderData()
  const { stremio: said } = Route.useSearch()
  return (
    <Home
      home={home}
      shelves={shelves}
      reminder={
        <StremioReminder slug={home.person} questions={stremio} answer={said} />
      }
    />
  )
}
