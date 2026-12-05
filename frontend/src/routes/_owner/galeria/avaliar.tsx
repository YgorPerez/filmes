import {
  createFileRoute,
  useBlocker,
  useNavigate,
} from '@tanstack/react-router'
import { useCallback, useRef } from 'react'
import { readRatingMode } from '#/content/gallery'
import { ratingModeSearch } from '#/content/gallery-rating'
import { GalleryRatingScreen } from '#/ui/gallery-rating'
import { GALLERY_RATING } from '#/ui/gallery-rating.copy'

export const Route = createFileRoute('/_owner/galeria/avaliar')({
  validateSearch: ratingModeSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => readRatingMode({ data: deps }),
  staticData: { wide: true },
  component: RatingModeRoute,
})

function RatingModeRoute() {
  const navigate = useNavigate({ from: Route.fullPath })
  // Leaving by one of the app's links with a draft asks first; a filter or
  // "Mais filmes" stays on this page and keeps the draft.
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
  return (
    <GalleryRatingScreen
      view={Route.useLoaderData()}
      search={Route.useSearch()}
      onSearch={(next, hash) =>
        navigate({ search: next, hash, resetScroll: hash === undefined })
      }
      onPending={onPending}
    />
  )
}
