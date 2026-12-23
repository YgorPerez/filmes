import { createFileRoute, redirect } from '@tanstack/react-router'
import { filmParam } from '#/content/catalog-search'
import { isHistoryNotice } from '#/content/person-action'
import { FILM_RATING_ID } from '#/content/paths'
import { DiaryScreen } from '#/ui/diary'
import { useListPages, myHistoryQuery } from '#/ui/social-queries'
import { pendingShape } from '#/ui/page-pending'

// Her Diário (#2983, map #2937 D31): every watch, newest first by the day, from every source, a page of the engine's
// cursor at a time as it scrolls. A post of an entry comes back here with `?feito=`, and the pages are read again; a
// refusal stays in the entry's sheet. A link of the first Diário with `?filme=<id>`, which registered the film, opens
// the film's page, where a Nota is a watch with its day (#1743).
export const Route = createFileRoute('/_owner/diario/')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: isHistoryNotice(search.feito) ? search.feito : undefined,
    filme: filmParam(search.filme),
  }),
  beforeLoad: ({ search }) => {
    if (search.filme === undefined) return
    throw redirect({
      href: `/filme/${encodeURIComponent(search.filme)}#${FILM_RATING_ID}`,
      statusCode: 301,
    })
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureInfiniteQueryData(myHistoryQuery())
  },
  component: DiaryRoute,
  pendingComponent: pendingShape('grid'),
})

function DiaryRoute() {
  const { feito } = Route.useSearch()
  const { queryClient } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const query = myHistoryQuery()
  const list = useListPages(query)
  const first = list.pages[0] ?? null
  const read = list.pages.filter((page) => page !== null)
  const diary =
    first === null
      ? null
      : {
          items: read.flatMap((page) => page.items),
          series: first.series,
          counts: first.counts,
          more: read.at(-1)?.next != null,
        }
  return (
    <DiaryScreen
      diary={diary}
      notice={feito}
      more={list}
      onPosted={() =>
        void queryClient.invalidateQueries({ queryKey: query.queryKey })
      }
      onNoticeSeen={() =>
        void navigate({
          search: { feito: undefined, filme: undefined },
          replace: true,
          resetScroll: false,
        })
      }
    />
  )
}
