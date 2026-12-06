import { createFileRoute } from '@tanstack/react-router'
import { readHome } from '#/content/sessions'
import { readHomeShelves } from '#/content/shelves'
import { Home } from '#/ui/home'

export const Route = createFileRoute('/_owner/')({
  // The shelves are not awaited: the counter renders first, and they
  // stream in when the engine has ranked them (#654).
  loader: async () => ({
    home: await readHome(),
    shelves: readHomeShelves(),
  }),
  component: HomePage,
})

function HomePage() {
  const { home, shelves } = Route.useLoaderData()
  return <Home home={home} shelves={shelves} />
}
