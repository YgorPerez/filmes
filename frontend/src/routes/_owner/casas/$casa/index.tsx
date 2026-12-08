import { useCallback } from 'react'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { householdCollectionSearch } from '#/content/household-collection'
import { readHouseholdCollection } from '#/content/household-collection-read'
import { householdDefaultsSearch } from '#/content/household-defaults'
import { readDefaultsChoices } from '#/content/household-defaults-read'
import { householdSearch } from '#/content/household-form'
import {
  householdListSearch,
  readHouseholdListSection,
  readHouseholdSeen,
} from '#/content/household-list'
import { readHouseholdStats } from '#/content/household-stats'
import { readHouseholdPage } from '#/content/households'
import { readHouseholdShows } from '#/content/household-shows'
import { readShowDone, showSearch } from '#/content/show-progress'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/lost'
import { pendingShape } from '#/ui/page-pending'

// A Casa's page (#487). One the Dono is not in is the 404, the same as one
// that does not exist (#485).
export const Route = createFileRoute('/_owner/casas/$casa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...householdSearch(search),
    ...householdDefaultsSearch(search),
    ...householdCollectionSearch(search),
    ...householdListSearch(search),
    ...showSearch(search),
  }),
  loader: async ({ params }) => {
    // The Lista da Casa (#502) beside the Casa: null for a Casa she is
    // not in, which is the 404 anyway. Its shows (#526) the same.
    const [household, choices, collection, list, stats, shows] =
      await Promise.all([
        readHouseholdPage({ data: params.casa }),
        readDefaultsChoices(),
        readHouseholdCollection({ data: params.casa }),
        readHouseholdListSection({ data: params.casa }),
        readHouseholdStats({ data: params.casa }),
        readHouseholdShows({ data: params.casa }),
      ])
    if (household === 'unknown') throw notFound()
    return { household, choices, collection, list, stats, shows }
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
      stats={stats}
      {...(shows && {
        shows: { shows, ...(showDone && { done: showDone }) },
      })}
    />
  )
}
