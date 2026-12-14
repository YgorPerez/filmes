import { AppLink } from './ds/button'

const SITE_FOOTER = { credits: 'Créditos das fontes' } as const

// The footer with the link to the sources' credits (#292), only where
// someone without the app's tabs lands: `/entrar` and the Session link's
// pages (`/participar`, Como foi). In the app the link is a row of Você
// (#1537); the attributions the sources ask for next to the data
// ("dados: JustWatch", "Fonte: Wikidata") stay where they are.

/** The credits page's route (`routes/creditos.tsx`). */
export const CREDITS_PATH = '/creditos'

/** The page's column, so the footer shares its left edge: `page` the
 * 720px of the Session link's pages (#1037), `card` the 464px of
 * `/entrar`'s card. */
const WIDTHS = {
  page: 'max-w-page',
  card: 'max-w-[464px]',
} as const

export function SiteFooter({
  width = 'page',
}: {
  width?: keyof typeof WIDTHS
}) {
  return (
    <footer className="mt-auto border-t border-rule">
      <div className={`mx-auto px-2xl py-md text-meta ${WIDTHS[width]}`}>
        <AppLink
          href={CREDITS_PATH}
          className="inline-flex min-h-touch items-center text-ink-2 underline underline-offset-3 hover:text-ink"
        >
          {SITE_FOOTER.credits}
        </AppLink>
      </div>
    </footer>
  )
}
