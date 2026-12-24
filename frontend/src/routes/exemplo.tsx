import { createFileRoute } from '@tanstack/react-router'
import { BillboardExample } from '#/ui/billboard'
import { linkPreview } from '#/ui/link-preview'

// "Ver um exemplo" (#1178), open to anyone: a made-up night's Cartaz,
// written in the code, so it reads no Pessoa and no Sessão and needs no
// loader. Only `head` stays in the entry chunk; the page is its own chunk,
// loaded when someone follows the link on `/entrar`. A search engine has
// nothing to index here: the night does not exist. Its link preview says
// what the page is, over the default card (#1994).
export const Route = createFileRoute('/exemplo')({
  head: ({ match }) => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      ...linkPreview({
        origin: match.context.origin,
        path: '/exemplo',
        title: 'O Cartaz de uma noite',
        description:
          'É isto que o Finder responde quando alguém pede um filme: a lista, o porquê de cada um e os Votos de quem vai assistir.',
      }),
    ],
  }),
  component: ExamplePage,
})

function ExamplePage() {
  const { owner } = Route.useRouteContext()
  return <BillboardExample signedIn={Boolean(owner)} />
}
