import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { isSimklError, SIMKL_PATH } from '#/content/connected-services'
import { withOwnSignIn } from '#/content/own-sign-in'
import { SimklScreen } from '#/ui/service-page'
import { AppShell } from '#/ui/shell'

// `/simkl` (#4197): any Pessoa with an email connects her Simkl here, as on
// `/trakt`. While Simkl is off, or has no keys here, there is no such page.
export const Route = createFileRoute('/simkl')({
  validateSearch: (search) => ({
    erro: isSimklError(search.erro) ? search.erro : undefined,
  }),
  loader: ({ context }) =>
    withOwnSignIn(context.owner, async () => {
      const { readSimklPage } = await import('#/content/import-actions')
      const page = await readSimklPage()
      if (page.status === 'off') throw notFound()
      return page
    }),
  component: SimklRoute,
})

/** How often the page looks again while the list is being read. */
const AGAIN_MS = 4000

function SimklRoute() {
  const { owner } = Route.useRouteContext()
  const page = Route.useLoaderData()
  const error = Route.useSearch().erro
  const router = useRouter()
  const reading = page.status === 'connected' && page.reading
  useEffect(() => {
    if (!reading) return
    const timer = setInterval(() => void router.invalidate(), AGAIN_MS)
    return () => clearInterval(timer)
  }, [reading, router])
  if (!owner) return <SimklScreen page={page} error={error} />
  return (
    <AppShell owner={owner} path={SIMKL_PATH} alert={null}>
      <SimklScreen page={page} error={error} inApp />
    </AppShell>
  )
}
