import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { isBusy } from '@filmes/finder/service-connections'
import { useEffect } from 'react'
import { SERVICES_PATH, servicesSearch } from '#/content/connected-services'
import { withOwnSignIn } from '#/content/own-sign-in'
import { ServicesScreen } from '#/ui/service-page'
import { useFromApp } from '#/ui/from-app'
import { AppShell } from '#/ui/shell'

// `/servicos` (#4196): any Pessoa with an email connects her services here. A Dono sees it in the app shell; anyone else, on its
// own.
export const Route = createFileRoute('/servicos')({
  validateSearch: servicesSearch,
  loader: ({ context }) =>
    withOwnSignIn(context.owner, async () => {
      const { readServicesPage } = await import('#/content/import-actions')
      const page = await readServicesPage()
      if (page.status === 'off') throw notFound()
      return page
    }),
  component: ServicesRoute,
})

/** How often the page looks again while something of hers goes on. */
const AGAIN_MS = 4000

function ServicesRoute() {
  const { owner } = Route.useRouteContext()
  const page = Route.useLoaderData()
  const { servico, feito, erro, app } = Route.useSearch()
  const fromApp = useFromApp(app === 1)
  const router = useRouter()
  const busy = page.status === 'open' && page.services.some(isBusy)
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => void router.invalidate(), AGAIN_MS)
    return () => clearInterval(timer)
  }, [busy, router])
  // The app asks for one service, which on a phone is far down the page.
  const asked = app === 1 ? servico : undefined
  useEffect(() => {
    if (asked !== undefined) document.getElementById(asked)?.scrollIntoView()
  }, [asked])
  const screen = (
    <ServicesScreen
      page={page}
      service={servico}
      notice={feito}
      error={erro}
      inApp={owner !== null}
      fromApp={fromApp}
    />
  )
  if (!owner) return screen
  return (
    <AppShell owner={owner} path={SERVICES_PATH} alert={null}>
      {screen}
    </AppShell>
  )
}
