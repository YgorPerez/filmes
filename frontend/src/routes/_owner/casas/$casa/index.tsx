import { searchYear } from '#/content/stats'
import { useCallback } from 'react'
import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  householdCollectionSearch,
  householdDefaultsSearch,
} from '#/content/session-request'
import {
  householdListSearch,
  readHouseholdListSection,
  readHouseholdSeen,
  readHouseholdStats,
  readHouseholdShows,
} from '#/content/household-collection'
import {
  readHouseholdCollection,
  readDefaultsChoices,
  readHouseholdPage,
} from '#/content/household-collection'
import { householdSearch } from '#/content/session-request'
import { sessionLinkHeaders } from '#/content/paths'
import { readShowDone, showSearch } from '#/content/person-action'
import { approvalRequest, type ApprovalSearch } from '#/ui/approval-request'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/outside-shell'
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
    // `approvalRequest` checks them: this runs in every page's entry chunk.
    ...({
      aparelho: search.aparelho,
      aprovar: search.aprovar,
      perfil: search.perfil,
    } as ApprovalSearch),
  }),
  loaderDeps: ({ search }) => ({ year: search.ano ?? null }),
  loader: async ({ params, deps }) => {
    // The Lista da Casa (#502) beside the Casa: null for a Casa she is
    // not in, which is the 404 anyway. Its shows (#526) the same.
    const [household, choices, collection, list, stats, shows] =
      await Promise.all([
        readHouseholdPage({ data: params.casa }),
        readDefaultsChoices(),
        readHouseholdCollection({ data: params.casa }),
        readHouseholdListSection({ data: params.casa }),
        readHouseholdStats({
          data: { household: params.casa, year: deps.year },
        }),
        readHouseholdShows({ data: params.casa }),
      ])
    if (household === 'unknown') throw notFound()
    return { household, choices, collection, list, stats, shows }
  },
  // The address of an approval holds its code.
  headers: ({ match }): Record<string, string> =>
    match.search.aprovar ? sessionLinkHeaders : {},
  notFoundComponent: () => <NotFound what="household" />,
  component: HouseholdRoute,
  pendingComponent: pendingShape('person'),
})

function HouseholdRoute() {
  const search = Route.useSearch()
  const {
    feito,
    erro,
    padroes,
    'padroes-erro': defaultsRefusal,
    colecao,
    'colecao-erro': collectionRefusal,
    lista,
  } = search
  const { owner } = Route.useRouteContext()
  const { household, choices, collection, list, stats, shows } =
    Route.useLoaderData()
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
      approval={approvalRequest(search)}
      defaults={{
        choices,
        saved: padroes === 'salvos',
        refusal: defaultsRefusal,
      }}
      collection={{
        films: collection,
        notice: colecao,
        refusal: collectionRefusal,
      }}
      list={{
        section: list,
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
