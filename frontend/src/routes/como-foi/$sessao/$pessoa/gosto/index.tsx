import { createFileRoute } from '@tanstack/react-router'
import { guestImportResult, sessionLinkHeaders } from '#/content/paths'
import { quickReactionHome, quickReactionTastePostPath } from '#/content/paths'
import { GuestImport } from '#/ui/guest-link'
import { GUEST_IMPORT } from '#/ui/import-status'
import { QuickReactionExpired } from '#/ui/operations'
import { SiteFooter } from '#/ui/feed'

// Como foi's Trazer gosto (#1356): the guest who gave her Nota brings her
// Letterboxd or Trakt, after the night too, on the same key. No login.
export const Route = createFileRoute('/como-foi/$sessao/$pessoa/gosto/')({
  validateSearch: (search: Record<string, unknown>) => ({
    chave: typeof search.chave === 'string' ? search.chave : undefined,
    ...guestImportResult(search),
  }),
  loaderDeps: ({ search: { chave } }) => ({ chave }),
  loader: async ({ params, deps }) => ({
    ...(await (
      await import('#/content/session-link')
    ).readQuickReactionTaste({
      data: {
        session: params.sessao,
        person: params.pessoa,
        chave: deps.chave,
      },
    })),
    title: GUEST_IMPORT.title,
  }),
  headers: () => sessionLinkHeaders,
  component: QuickReactionTasteRoute,
})

function QuickReactionTasteRoute() {
  const { sessao, pessoa } = Route.useParams()
  const { chave = '', erro, feito, notas, vistos } = Route.useSearch()
  const { taste, traktOff } = Route.useLoaderData()
  return (
    <div className="flex min-h-dvh flex-col bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-8 pb-10">
        {taste === 'expired' ? (
          <QuickReactionExpired />
        ) : (
          <GuestImport
            guest={taste === 'guest'}
            action={quickReactionTastePostPath(sessao, pessoa, chave)}
            back={quickReactionHome(sessao, pessoa, chave)}
            refusal={erro}
            done={
              feito && { notice: feito, ratings: notas ?? 0, seen: vistos ?? 0 }
            }
            afterNight
            traktOff={traktOff}
          />
        )}
      </main>
      <SiteFooter child />
    </div>
  )
}
