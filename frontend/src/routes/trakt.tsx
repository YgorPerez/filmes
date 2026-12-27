import { createFileRoute, notFound } from '@tanstack/react-router'
import { withOwnSignIn } from '#/content/own-sign-in'
import { isTraktError } from '#/content/gallery-search'
import { TraktScreen } from '#/ui/login'
import { AppShell } from '#/ui/shell'

// `/trakt` (#295): any Pessoa with an email connects her Trakt here. A
// Dono sees it in the app shell, with the way back to Importar (#274);
// anyone else, on its own.
export const Route = createFileRoute('/trakt')({
  validateSearch: (search) => ({
    erro: isTraktError(search.erro) ? search.erro : undefined,
  }),
  loader: ({ context }) =>
    withOwnSignIn(context.owner, async () => {
      const { readTraktPage } = await import('#/content/import-actions')
      const page = await readTraktPage()
      if (page.status === 'off') throw notFound()
      return page
    }),
  component: TraktRoute,
})

function TraktRoute() {
  const { owner } = Route.useRouteContext()
  const page = Route.useLoaderData()
  const error = Route.useSearch().erro
  if (!owner) return <TraktScreen page={page} error={error} />
  return (
    <AppShell owner={owner} path="/trakt" alert={null}>
      <TraktScreen page={page} error={error} inApp />
    </AppShell>
  )
}
