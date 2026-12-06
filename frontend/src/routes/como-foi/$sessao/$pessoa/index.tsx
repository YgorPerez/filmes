import { createFileRoute } from '@tanstack/react-router'
import {
  NOT_SEEN,
  quickReactionHome,
  quickReactionPath,
} from '#/content/quick-reaction-address'
import { readQuickReaction } from '#/content/quick-reaction'
import { sessionLinkHeaders } from '#/content/session-link-address'
import { SiteFooter } from '#/ui/kit/site-footer'
import { QuickReaction } from '#/ui/quick-reaction'
import { QUICK_REACTION } from '#/ui/quick-reaction.copy'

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
  headers: () => sessionLinkHeaders,
  component: QuickReactionRoute,
})

function QuickReactionRoute() {
  const { sessao, pessoa } = Route.useParams()
  const search = Route.useSearch()
  const { view } = Route.useLoaderData()
  const chave = search.chave ?? ''
  return (
    <div className="flex min-h-dvh flex-col bg-ground">
      <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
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
      <SiteFooter width="link" />
    </div>
  )
}
