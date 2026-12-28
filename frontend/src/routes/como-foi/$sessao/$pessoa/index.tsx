import { guestIntent } from '@filmes/finder/handoff'
import { useHydrated } from '#/ui/post-form'
import { createFileRoute } from '@tanstack/react-router'
import { NOT_SEEN, quickReactionHome, quickReactionPath } from '#/content/paths'
import { sessionLinkHeaders } from '#/content/paths'
import { QuickReaction } from '#/ui/operations'
import { QUICK_REACTION } from '#/ui/quick-reaction-labels'
import { quickReactionMeta } from '#/ui/quick-reaction-preview'
import { previewHead } from '#/ui/route-head'
import { SiteFooter } from '#/ui/feed'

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
  loader: async ({ params, deps, context: { origin } }) => {
    const { readQuickReaction } = await import('#/content/session-link')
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
      // The film's card, whose address is the film's alone, and `og:url`
      // without the key. Without a film, or with a key that no longer
      // opens, the root's default card names none.
      meta:
        view.state === 'film'
          ? quickReactionMeta({
              origin,
              session: params.sessao,
              person: params.pessoa,
              film: view.film,
            })
          : [],
    }
  },
  // The link's preview in a chat (#1998), built in the loader (#1995).
  head: previewHead,
  headers: () => sessionLinkHeaders,
  component: QuickReactionRoute,
})

function QuickReactionRoute() {
  const { sessao, pessoa } = Route.useParams()
  const search = Route.useSearch()
  const { view } = Route.useLoaderData()
  const chave = search.chave ?? ''
  const { origin } = Route.useRouteContext()
  const android =
    useHydrated() &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent)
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
        {/* It comes after the page: below, it moves no Nota under a tap (#2741). */}
        {android && view.state === 'film' && (
          <a
            className="min-h-control text-control-s underline"
            href={guestIntent(
              new URL(quickReactionHome(sessao, pessoa, chave), origin).href,
            )}
          >
            Abrir no app
          </a>
        )}
      </main>
      <SiteFooter child />
    </div>
  )
}
