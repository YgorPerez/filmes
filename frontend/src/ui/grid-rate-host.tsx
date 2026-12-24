import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import {
  exploreHref,
  listHref,
  rateHref,
  type ExploreRouteSearch,
} from '#/content/explore-search'
import { RATING_MODE_SEND } from '#/content/gallery-search'
import {
  useGalleryRatingDraft,
  type PendingDraft,
} from './gallery-rating-draft'
import { stampSeen } from './gallery-query'
import { GridRate } from './grid-rate'

// The stars and the Pronto bar come with the rating page's module, once she turns Dar notas on or has Notas waiting:
// Explorar's own navigation stays within its network budget.
const RateFoot = lazy(async () => ({
  default: (await import('./ratings')).RateFoot,
}))

/** Pronto posts with the page's address, which it comes back to. */
const actionOf = (search: ExploreRouteSearch) => {
  const { feito: _, vistos: __, erro: ___, ...rest } = search
  const query = exploreHref(rest).split('?')[1]
  return RATING_MODE_SEND + (query ? `?${query}` : '')
}

/** Dar notas over Explorar's lists, for the Dono `owner` (#3174). It stays
 * mounted while she goes from one list to another, on or off, so what waits
 * for Pronto does too. */
export function GridRateHost({
  owner,
  search,
  onToggle,
  children,
}: {
  owner: { person: string; name: string }
  search: ExploreRouteSearch
  onToggle: () => void
  children: ReactNode
}) {
  const client = useQueryClient()
  const on = search.avaliar === 1
  const state = useGalleryRatingDraft(
    owner.person,
    true,
    (next) => next.pessoa !== undefined,
  )
  const [written, setWritten] = useState<PendingDraft>({})
  const { draft, open, setOpen } = state
  const list = listHref(search)
  const waiting = Object.keys(draft).length > 0
  return (
    <GridRate
      value={{
        on,
        href: on ? list : rateHref(list),
        toggle: () => {
          setOpen(null)
          onToggle()
        },
        draft,
        written,
        open: open?.id,
        choose: setOpen,
        foot: (on || waiting || search.feito !== undefined || search.erro) && (
          <Suspense fallback={null}>
            <RateFoot
              name={owner.name}
              state={state}
              action={actionOf(search)}
              said={search}
              onWritten={(gone) => {
                stampSeen(client, gone)
                setWritten((all) => ({ ...all, ...gone }))
              }}
            />
          </Suspense>
        ),
      }}
    >
      {children}
    </GridRate>
  )
}
