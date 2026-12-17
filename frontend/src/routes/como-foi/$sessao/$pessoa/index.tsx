import { createFileRoute } from '@tanstack/react-router'
import {
  NOT_SEEN,
  quickReactionCard,
  quickReactionHome,
  quickReactionPath,
} from '#/content/paths'
import { readQuickReaction } from '#/content/session-link'
import { sessionLinkHeaders } from '#/content/paths'
import { SiteFooter } from '#/ui/feed'
import { QuickReaction } from '#/ui/operations'
import { QUICK_REACTION } from '#/ui/social-labels'
import { linkPreview } from '#/ui/link-preview'

// The Como foi page (#581): one Presente's Nota in one tap, from the
// Lembrete or a link the Dono copied. No login: the key is the link's.
export const Route = createFileRoute('/como-foi/$sessao/$pessoa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    chave: typeof search.chave === 'string' ? search.chave : undefined,
    mudar: search.mudar === 1 || search.mudar === '1' ? 1 : undefined,
    erro: search.erro === 1 || search.erro === '1' ? 1 : undefined,
    [NOT_SEEN]:
      search[NOT_SEEN] === 1 || search[NOT_SEEN] === '1' ? 1 : undefined,
  }),
  loaderDeps: ({ search: { chave } }) => ({ chave }),
  loader: async ({ params, deps }) => {
    const view = await readQuickReaction({
      data: {
        session: params.sessao,
        person: params.pessoa,
        chave: deps.chave,
      },
    })
    return {
      view,
      title:
        view.state === 'film'
          ? QUICK_REACTION.ask(view.film.title, view.name)
          : view.state === 'expired'
            ? QUICK_REACTION.expired
            : QUICK_REACTION.noFilm,
    }
  },
  // The link's preview in a chat (#1998): the film's card, whose address
  // is the film's alone, and `og:url` without the key. Without a film, or
  // with a key that no longer opens, the root's default card names none.
  head: ({ match, params, loaderData }) => ({
    meta:
      loaderData?.view.state === 'film'
        ? [
            ...linkPreview({
              origin: match.context.origin,
              path: quickReactionPath(params.sessao, params.pessoa),
              title: QUICK_REACTION.preview.title(loaderData.view.film.title),
              description: QUICK_REACTION.preview.description,
              card: quickReactionCard(loaderData.view.film),
            }),
          ]
        : [],
  }),
  headers: () => sessionLinkHeaders,
  component: QuickReactionRoute,
})

function QuickReactionRoute() {
  const { sessao, pessoa } = Route.useParams()
  const search = Route.useSearch()
  const { view } = Route.useLoaderData()
  const chave = search.chave ?? ''
  return (
    <div className="flex min-h-dvh flex-col bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-8 pb-10">
        <QuickReaction
          view={view}
          action={`${quickReactionPath(sessao, pessoa)}/enviar`}
          chave={chave}
          change={`${quickReactionHome(sessao, pessoa, chave)}&mudar=1`}
          changing={search.mudar === 1}
          notSeen={search[NOT_SEEN] === 1}
          failed={search.erro === 1}
        />
      </main>
      <SiteFooter />
    </div>
  )
}
