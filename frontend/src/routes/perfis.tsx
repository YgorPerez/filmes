import { homeTimeZone } from '@filmes/finder/home-sessions'
import { createFileRoute, redirect } from '@tanstack/react-router'
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { ownerQuery } from '#/content/owner'
import { readSharedHousehold, searchText } from '#/content/shared-household'
import { useProfileOpened } from '#/ui/profile-follow'
import { SharedHouseholdPage } from '#/ui/shared-household'

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    escolha: searchText(search.escolha),
    sessao: searchText(search.sessao) ?? '',
    pessoa: searchText(search.pessoa) ?? '',
    explorar: searchText(search.explorar),
    filme: searchText(search.filme),
    continuar: searchText(search.continuar),
    erro: ['perfis', 'limite', 'pin', 'entrada'].find(
      (error) => error === search.erro,
    ),
    /** The seconds until another PIN is taken (#3675): the page reads them. */
    espera: search.espera as string | number | undefined,
    grupo: search.grupo === 'sim' ? ('sim' as const) : undefined,
    ajustes: (['perfil', 'aparelho', 'casa'] as const).find(
      (area) => area === search.ajustes,
    ),
  }),
  // Keep the SSR match independent of the browser zone. Shelf keys include it.
  gcTime: 0,
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    film: search.filme,
    session: search.sessao,
    explore: search.explorar,
  }),
  beforeLoad: ({ context }) => {
    if (context.owner && !context.owner.casa) throw redirect({ to: '/' })
  },
  loader: async ({ deps }) => {
    const timeZone = homeTimeZone()
    const initial = await readSharedHousehold({ data: { ...deps, timeZone } })
    return { initial, timeZone }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: Profiles,
})

function useVerifiedHome() {
  const { initial, timeZone: loadedZone } = Route.useLoaderData()
  const timeZone = homeTimeZone()
  const deps = Route.useLoaderDeps()
  const id = initial && 'refreshId' in initial ? initial.refreshId : undefined
  const update = useQuery({
    queryKey: ['refresh-home', id, deps, timeZone],
    enabled: !!id || (!!initial?.selected && loadedZone !== timeZone),
    queryFn: () =>
      readSharedHousehold({ data: { ...deps, timeZone, refresh: true } }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const data = update.isSuccess ? update.data : initial
  return { data, stale: !!id && update.isError }
}

const forgetOwner = (client: QueryClient) =>
  client.removeQueries({ queryKey: ownerQuery.queryKey, exact: true })

/** Opening this page changed whose the others are (#3679): the next one asks
 * again, and the other tabs follow. */
function useOpened(person: string | undefined) {
  const client = useQueryClient()
  useProfileOpened(person, true)
  useEffect(() => forgetOwner(client), [client])
  useEffect(() => {
    if (person) forgetOwner(client)
  }, [client, person])
}

function Profiles() {
  const { data, stale } = useVerifiedHome()
  useOpened(data?.selected?.chooser)
  return (
    <SharedHouseholdPage
      data={data}
      stale={stale}
      search={Route.useSearch()}
      ask={Route.useLoaderDeps()}
    />
  )
}
