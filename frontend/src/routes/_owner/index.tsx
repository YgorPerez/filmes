import { createFileRoute } from '@tanstack/react-router'
import { readShows } from '#/content/people'
import { readHome } from '#/content/sessions'
import { readShowDone, showSearch } from '#/content/show-progress'
import { Home } from '#/ui/home'

export const Route = createFileRoute('/_owner/')({
  validateSearch: showSearch,
  loader: async ({ context }) => {
    const [home, shows] = await Promise.all([
      readHome(),
      readShows({ data: context.owner.person }),
    ])
    return { home, shows }
  },
  component: HomePage,
})

function HomePage() {
  const { home, shows } = Route.useLoaderData()
  return (
    <Home
      home={home}
      shows={shows}
      showDone={readShowDone(Route.useSearch())}
    />
  )
}
