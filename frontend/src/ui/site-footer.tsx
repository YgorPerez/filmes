import {
  CREDITS_PATH,
  PRIVACY_EMAIL,
  PRIVACY_PATH,
  TERMS_PATH,
} from '#/content/paths'
import { AppLink } from './ds/button'

const SITE_FOOTER = {
  privacy: 'Política de privacidade',
  terms: 'Termos de uso',
  credits: 'Créditos das fontes',
  contact: 'Privacidade:',
} as const

// The footer with the privacy policy, the terms of use (#2532, #2533), the sources' credits (#292) and the privacy
// address, only where someone without the app's tabs lands: `/entrar`, the Session link's pages (`/participar`, Como
// foi) and the policy itself. Its own file, out of the Feed's chunk. In the app the three are rows of Você (#1537);
// the attributions the sources ask for next to the data ("dados: JustWatch", "Fonte: Wikidata") stay where they are.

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
  const link =
    'inline-flex min-h-touch items-center text-ink-2 underline underline-offset-3 hover:text-ink'
  return (
    <footer className="mt-auto border-t border-rule">
      <div
        className={`mx-auto flex flex-col px-2xl py-md text-meta ${WIDTHS[width]}`}
      >
        <p className="flex flex-wrap gap-x-lg">
          <AppLink href={PRIVACY_PATH} className={link}>
            {SITE_FOOTER.privacy}
          </AppLink>
          <AppLink href={TERMS_PATH} className={link}>
            {SITE_FOOTER.terms}
          </AppLink>
          <AppLink href={CREDITS_PATH} className={link}>
            {SITE_FOOTER.credits}
          </AppLink>
        </p>
        <p className="flex flex-wrap items-center gap-x-xs text-ink-2">
          {SITE_FOOTER.contact}
          <a href={`mailto:${PRIVACY_EMAIL}`} className={link}>
            {PRIVACY_EMAIL}
          </a>
        </p>
      </div>
    </footer>
  )
}
