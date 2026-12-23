import { useCallback } from 'react'
import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  householdCollectionSearch,
  householdDefaultsSearch,
} from '#/content/session-request'
import {
  householdListSearch,
  readHouseholdSeen,
  readHouseholdStats,
  readHouseholdShows,
} from '#/content/household-collection'
import {
  readDefaultsChoices,
  readHouseholdPage,
} from '#/content/household-collection'
import { householdSearch } from '#/content/session-request'
import { readShowDone } from '#/content/person-action'
import { searchYear } from '#/content/stats-search'
import { showSearch } from '#/content/show-search'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/not-found'
import { pendingShape } from '#/ui/page-pending'

// A Casa's page (#487). One the Dono is not in is the 404, the same as one
// that does not exist (#485).
export const Route = createFileRoute('/_owner/casas/$casa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...householdSearch(search),
    ano: searchYear(search.ano) ?? undefined,
    ...householdDefaultsSearch(search),
    ...householdCollectionSearch(search),
    ...householdListSearch(search),
    ...showSearch(search),
  }),
  loaderDeps: ({ search }) => ({ year: search.ano ?? null }),
  loader: async ({ params, deps }) => {
    // Its shows (#526) beside the Casa: null for a Casa she is not in,
    // which is the 404 anyway.
    const [household, choices, stats, shows] = await Promise.all([
      readHouseholdPage({ data: params.casa }),
      readDefaultsChoices(),
      readHouseholdStats({
        data: { household: params.casa, year: deps.year },
      }),
      readHouseholdShows({ data: params.casa }),
    ])
    if (household === 'unknown') throw notFound()
    return { household, choices, stats, shows }
  },
  notFoundComponent: () => <NotFound what="household" />,
  component: HouseholdRoute,
  pendingComponent: pendingShape('person'),
})

function HouseholdRoute() {
  const search = Route.useSearch()
  const {
    feito,
    erro,
    ajustes,
    padroes,
    'padroes-erro': defaultsRefusal,
    colecao,
    'colecao-erro': collectionRefusal,
    lista,
  } = search
  const { owner } = Route.useRouteContext()
  const { household, choices, stats, shows } = Route.useLoaderData()
  const showDone = readShowDone(search)
  const { casa } = Route.useParams()
  // Which members saw the films the Queremos ver search finds (#1104).
  const describe = useCallback(
    (ids: readonly string[]) =>
      readHouseholdSeen({ data: { household: casa, ids: [...ids] } }),
    [casa],
  )
  return (
    <HouseholdScreen
      household={household}
      self={owner.person}
      notice={feito}
      refusal={erro}
      technical={ajustes !== undefined}
      defaults={{
        choices,
        saved: padroes === 'salvos',
        refusal: defaultsRefusal,
      }}
      collection={{
        notice: colecao,
        refusal: collectionRefusal,
      }}
      list={{
        notice: lista,
        describe,
      }}
      year={search.ano}
      stats={stats}
      {...(shows && {
        shows: { shows, ...(showDone && { done: showDone }) },
      })}
    />
  )
}
