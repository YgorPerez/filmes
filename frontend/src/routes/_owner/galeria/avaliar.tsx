import { SagaPicker } from '#/ui/saga-picker'
import { useOwnerSagas } from '#/ui/owner-sagas-query'
import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ratingModeSearch } from '#/content/gallery-rating'
import { galleryViewOf, ratingModeQuery } from '#/ui/gallery-query'
import { GalleryRatingScreen } from '#/ui/gallery-rating'
import { GALLERY_RATING } from '#/ui/gallery-rating.copy'
import { useListPages } from '#/ui/kit/infinite-list'
import { useLeaveQuestion } from '#/ui/kit/leave-guard'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/galeria/avaliar')({
  validateSearch: ratingModeSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    await context.queryClient.ensureInfiniteQueryData(ratingModeQuery(deps))
  },
  component: RatingModeRoute,
  pendingComponent: pendingShape('grid'),
})

function RatingModeRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const list = useListPages(ratingModeQuery(search))
  // Leaving by one of the app's links with a draft asks first (#968); a
  // filter stays on this page and keeps the draft.
  const onUnsaved = useLeaveQuestion(GALLERY_RATING.leave)
  const first = list.pages[0] ?? { kind: 'unavailable' as const }
  // The opened saga's films, counted in the Pronto bar (#1513).
  const [sagaPending, setSagaPending] = useState(0)
  const sagas = useOwnerSagas(
    first.kind === 'page' && !first.self ? first.person : undefined,
  )
  return (
    <GalleryRatingScreen
      view={first}
      gallery={galleryViewOf(
        list.pages.map((page) => (page?.kind === 'page' ? page.gallery : null)),
      )}
      more={list}
      search={search}
      onSearch={(next) => navigate({ search: next })}
      onUnsaved={onUnsaved}
      sagas={
        first.kind === 'page' && (
          <SagaPicker
            key={first.person}
            {...sagas}
            name={first.self ? undefined : first.name}
            stayOnPage
            onPending={setSagaPending}
          />
        )
      }
      sagaPending={sagaPending}
    />
  )
}
