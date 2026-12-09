import { createFileRoute } from '@tanstack/react-router'
import { readTip } from '#/content/tip'
import { tipSearch } from '#/content/tip-address'
import { TipScreen } from '#/ui/tip'
import { pendingShape } from '#/ui/page-pending'

// The Dica (#1179): three taps in the address (`tipo`, `clima`, `onde`)
// and one film for the logged-in Dono; `fora` carries the films "Outra"
// already gave. Nothing is recorded.
export const Route = createFileRoute('/_owner/dica')({
  validateSearch: tipSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => readTip({ data: deps }),
  component: TipRoute,
  pendingComponent: pendingShape('list'),
})

function TipRoute() {
  return <TipScreen page={Route.useLoaderData()} />
}
