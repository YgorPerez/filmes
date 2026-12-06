import {
  createFileRoute,
  useBlocker,
  useNavigate,
} from '@tanstack/react-router'
import { useCallback, useRef } from 'react'
import { ratingModeSearch } from '#/content/gallery-rating'
import { galleryViewOf, ratingModeQuery } from '#/ui/gallery-query'
import { GalleryRatingScreen } from '#/ui/gallery-rating'
import { GALLERY_RATING } from '#/ui/gallery-rating.copy'
import { useListPages } from '#/ui/kit/infinite-list'

export const Route = createFileRoute('/_owner/galeria/avaliar')({
  validateSearch: ratingModeSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    await context.queryClient.ensureInfiniteQueryData(ratingModeQuery(deps))
  },
  staticData: { wide: true },
  component: RatingModeRoute,
})

function RatingModeRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const list = useListPages(ratingModeQuery(search))
  // Leaving by one of the app's links with a draft asks first; a filter
  // stays on this page and keeps the draft.
  const pending = useRef(0)
  useBlocker({
    shouldBlockFn: ({ next }) =>
      pending.current > 0 &&
      next.pathname !== Route.fullPath &&
      !window.confirm(GALLERY_RATING.leave),
    enableBeforeUnload: false,
  })
  const onPending = useCallback((count: number) => {
    pending.current = count
  }, [])
  const first = list.pages[0] ?? { kind: 'unavailable' as const }
  return (
    <GalleryRatingScreen
      view={first}
      gallery={galleryViewOf(
        list.pages.map((page) => (page?.kind === 'page' ? page.gallery : null)),
      )}
      more={list}
      search={search}
      onSearch={(next) => navigate({ search: next })}
      onPending={onPending}
    />
  )
}
