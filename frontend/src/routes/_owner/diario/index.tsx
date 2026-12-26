import { createFileRoute, redirect } from '@tanstack/react-router'
import { kindFields, type KindFields } from '@filmes/finder/kind-choices'
import { filmParam } from '#/content/catalog-search'
import { isHistoryNotice } from '#/content/person-action'
import { FILM_RATING_ID } from '#/content/paths'
import { DiaryScreen } from '#/ui/diary'
import { diaryOf } from '#/ui/diary-view'
import { useKeptListPages } from '#/ui/cursor-list'
import { myHistoryQuery } from '#/ui/social-queries'
import { pendingShape } from '#/ui/page-pending'

// Her Diário (#2983, map #2937 D31): every watch, newest first by the day, from every source, a page of the engine's
// cursor at a time as it scrolls. A post of an entry comes back here with `?feito=`, and the pages are read again; a
// refusal stays in the entry's sheet. A link of the first Diário with `?filme=<id>`, which registered the film, opens
// the film's page, where a Nota is a watch with its day (#1743).
export const Route = createFileRoute('/_owner/diario/')({
  beforeLoad: ({ search }) => {
    const film = filmParam((search as Record<string, unknown>).filme)
    if (film === undefined) return
    throw redirect({
      href: `/filme/${encodeURIComponent(film)}#${FILM_RATING_ID}`,
      statusCode: 301,
    })
  },
  loader: async ({ context, location }) => {
    await context.queryClient.ensureInfiniteQueryData(
      myHistoryQuery(kindFields(location.search)),
    )
  },
  component: DiaryRoute,
  pendingComponent: pendingShape('grid'),
})

function DiaryRoute() {
  // Read here, not in a `validateSearch`: the entry chunk would carry it.
  const search: { feito?: unknown } = Route.useSearch()
  const { feito } = search
  const kinds = kindFields(search)
  const { queryClient } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const { list } = useKeptListPages(myHistoryQuery(kinds))
  const goTo = (next: KindFields) =>
    void navigate({ search: next, replace: true, resetScroll: false })
  return (
    <DiaryScreen
      diary={diaryOf(list?.pages)}
      kinds={kinds}
      onKinds={goTo}
      notice={isHistoryNotice(feito) ? feito : undefined}
      more={list ?? undefined}
      onPosted={() =>
        void queryClient.invalidateQueries({ queryKey: ['historico'] })
      }
      onNoticeSeen={() => goTo(kinds)}
    />
  )
}
