import { createFileRoute } from '@tanstack/react-router'
import { BillboardExample } from '#/ui/billboard-example'

// "Ver um exemplo" (#1178), open to anyone: a made-up night's Cartaz,
// written in the code, so it reads no Pessoa and no Sessão and needs no
// loader. Only `head` stays in the entry chunk; the page is its own chunk,
// loaded when someone follows the link on `/entrar`. A search engine has
// nothing to index here: the night does not exist.
export const Route = createFileRoute('/exemplo')({
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  component: ExamplePage,
})

function ExamplePage() {
  const { owner } = Route.useRouteContext()
  return <BillboardExample signedIn={Boolean(owner)} />
}
