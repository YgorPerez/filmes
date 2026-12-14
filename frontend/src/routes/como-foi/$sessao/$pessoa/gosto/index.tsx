import { createFileRoute } from '@tanstack/react-router'
import { guestImportResult } from '#/content/guest-link'
import {
  quickReactionHome,
  quickReactionTastePostPath,
} from '#/content/quick-reaction-address'
import { readQuickReactionTaste } from '#/content/quick-reaction'
import { sessionLinkHeaders } from '#/content/session-link-address'
import { GuestImport } from '#/ui/guest-link'
import { GUEST_IMPORT } from '#/ui/guest-import-refusals'
import { SiteFooter } from '#/ui/site-footer'
import { QuickReactionExpired } from '#/ui/quick-reaction'

// Como foi's Trazer gosto (#1356): the guest who gave her Nota brings her
// Letterboxd or Trakt, after the night too, on the same key. No login.
export const Route = createFileRoute('/como-foi/$sessao/$pessoa/gosto/')({
  validateSearch: (search: Record<string, unknown>) => ({
    chave: typeof search.chave === 'string' ? search.chave : undefined,
    ...guestImportResult(search),
  }),
  loaderDeps: ({ search: { chave } }) => ({ chave }),
  loader: async ({ params, deps }) => ({
    taste: await readQuickReactionTaste({
      data: {
        session: params.sessao,
        person: params.pessoa,
        chave: deps.chave,
      },
    }),
    title: GUEST_IMPORT.title,
  }),
  headers: () => sessionLinkHeaders,
  component: QuickReactionTasteRoute,
})

function QuickReactionTasteRoute() {
  const { sessao, pessoa } = Route.useParams()
  const { chave = '', erro, feito, notas, vistos } = Route.useSearch()
  const { taste } = Route.useLoaderData()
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
          />
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
