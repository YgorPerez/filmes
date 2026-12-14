import { createFileRoute } from '@tanstack/react-router'
import {
  isHistoryNotice,
  isHistoryRefusal,
  isHistoryWarning,
} from '#/content/history-form'
import { HistoryScreen } from '#/ui/history'
import { useListPages } from '#/ui/kit/infinite-list'
import { PostAnswers } from '#/ui/kit/post-form'
import { pendingShape } from '#/ui/page-pending'
import { myHistoryQuery } from '#/ui/social-queries'

// Her Histórico (#1743, map #1740), where the Diário was: every watch,
// newest first by the day, from every source, a page of the engine's
// cursor at a time as it scrolls. Editar and Apagar post to
// `/historico/enviar`, which comes back here with `?feito=` or `?erro=`
// (and `?aviso=` when a Trakt change did not reach Trakt, #1745),
// and a post reads the pages again.
export const Route = createFileRoute('/_owner/historico/')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: isHistoryNotice(search.feito) ? search.feito : undefined,
    erro: isHistoryRefusal(search.erro) ? search.erro : undefined,
    aviso: isHistoryWarning(search.aviso) ? search.aviso : undefined,
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureInfiniteQueryData(myHistoryQuery())
  },
  component: HistoryRoute,
  pendingComponent: pendingShape('list'),
})

function HistoryRoute() {
  const { feito, erro, aviso } = Route.useSearch()
  const { queryClient } = Route.useRouteContext()
  const query = myHistoryQuery()
  const list = useListPages(query)
  const first = list.pages[0] ?? null
  const read = list.pages.filter((page) => page !== null)
  const history =
    first === null
      ? null
      : {
          items: read.flatMap((page) => page.items),
          total: first.total,
          more: read.at(-1)?.next != null,
        }
  // A post changed a watch: the pages read are read again as the page goes
  // to the answer.
  const posted = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey })
    return false
  }
  return (
    <PostAnswers onAnswer={posted}>
      <HistoryScreen
        history={history}
        notice={feito}
        refusal={erro}
        warning={aviso}
        more={list}
      />
    </PostAnswers>
  )
}
