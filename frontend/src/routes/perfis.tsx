import { createFileRoute, redirect } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { waitSeconds } from '@filmes/finder/pin-wait'
import { readSharedHousehold, searchText } from '#/content/shared-household'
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
    /** The seconds until another PIN is taken (#3675). */
    espera: waitSeconds(search.espera),
    grupo: search.grupo === 'sim' ? ('sim' as const) : undefined,
    ajustes: (['perfil', 'aparelho', 'casa'] as const).find(
      (area) => area === search.ajustes,
    ),
  }),
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    film: search.filme,
    session: search.sessao,
    explore: search.explorar,
  }),
  beforeLoad: ({ context }) => {
    if (context.owner) throw redirect({ to: '/' })
  },
  loader: ({ deps }) => readSharedHousehold({ data: deps }),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: Profiles,
})

function useVerifiedHome() {
  const initial = Route.useLoaderData()
  const deps = Route.useLoaderDeps()
  const id = initial && 'refreshId' in initial ? initial.refreshId : undefined
  const update = useQuery({
    queryKey: ['refresh-home', id],
    enabled: !!id,
    queryFn: () => readSharedHousehold({ data: { ...deps, refresh: true } }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const data = id && update.isSuccess ? update.data : initial
  return { data, stale: !!id && update.isError }
}

function Profiles() {
  const { data, stale } = useVerifiedHome()
  return (
    <SharedHouseholdPage
      data={data}
      stale={stale}
      search={Route.useSearch()}
      ask={Route.useLoaderDeps()}
    />
  )
}
