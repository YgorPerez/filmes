import {
  queryOptions,
  useSuspenseQuery,
  type QueryClient,
} from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFailed } from '@filmes/finder/failure-report'
import { isBusy } from '@filmes/finder/service-connections'
import { useEffect } from 'react'
import {
  SERVICES_PATH,
  SERVICES_QUERY_KEY,
  servicesSearch,
} from '#/content/connected-services'
import { withOwnSignIn } from '#/content/own-sign-in'
import { ServicesScreen } from '#/ui/service-page'
import { useFromApp } from '#/ui/from-app'
import { AppShell } from '#/ui/shell'

/** How often the page looks again while something of hers goes on. */
const AGAIN_MS = 4000

async function readServices() {
  const { readServicesPage } = await import('#/content/import-actions')
  const page = await readServicesPage()
  if (page.status === 'off') throw notFound()
  return page
}

const servicesQuery = queryOptions({
  queryKey: SERVICES_QUERY_KEY,
  queryFn: readServices,
  staleTime: AGAIN_MS,
})

/** The page as it opens. One she already has opens with what it showed, and is
 * read again behind it by its query, as is one that is busy: so a read that
 * fails there leaves the page as it was (#5283). What she just changed
 * (`mutation-submit.ts`) is waited for. */
async function openServices(client: QueryClient) {
  const { queryKey } = servicesQuery
  const changed = client.getQueryState(queryKey)?.isInvalidated
  // One that began before the change does not have it.
  if (changed) await client.cancelQueries({ queryKey })
  await client.fetchQuery({
    ...servicesQuery,
    staleTime: changed ? 0 : Infinity,
  })
}

// `/servicos` (#4196): any Pessoa with an email connects her services here. A Dono sees it in the app shell; anyone else, on its
// own.
export const Route = createFileRoute('/servicos')({
  validateSearch: servicesSearch,
  loader: ({ context }) =>
    withOwnSignIn(context.owner, () => openServices(context.queryClient)),
  component: ServicesRoute,
})

const busy = (page?: Awaited<ReturnType<typeof readServices>>) =>
  page?.status === 'open' && page.services.some(isBusy)

/** What the page shows. While a service is busy it looks again, but not while
 * hidden: it looks as soon as it is shown. */
function useServices() {
  const { queryClient } = Route.useRouteContext()
  return useSuspenseQuery({
    ...servicesQuery,
    queryFn: () =>
      readServices().catch((error: { code?: unknown }) => {
        // The looks that fail in a row are one failure.
        if (queryClient.getQueryState(servicesQuery.queryKey)?.error)
          throw error
        return readFailed(error)
      }),
    refetchInterval: ({ state }) => busy(state.data) && AGAIN_MS,
    refetchOnWindowFocus: ({ state }) => busy(state.data) && 'always',
  }).data
}

function ServicesRoute() {
  const { owner } = Route.useRouteContext()
  const page = useServices()
  const { servico, feito, erro, app } = Route.useSearch()
  const fromApp = useFromApp(app === 1)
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
