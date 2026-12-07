import { SITE_FOOTER } from './site-footer.copy'

// The footer under every page a person opens (the Dono's, `/entrar` and the
// Session link's): one link, to the sources' credits (#292). The
// attributions the sources ask for live there, never on the cards. On the
// credits page itself the link stays, marked as the current page and
// quiet: no underline, nothing on hover.

/** The credits page's route (`routes/creditos.tsx`). */
export const CREDITS_PATH = '/creditos'

/** The page's column, so the footer shares its left edge: `page` the
 * 720px of most pages, `wide` the app frame's, 1040px from 900px on every Dono page (#973),
 * `card` the 464px of `/entrar`'s card. The Session link's pages take
 * `page`: their column is the 720px one (#1037). */
const WIDTHS = {
  page: 'max-w-page',
  wide: 'max-w-page min-[900px]:max-w-wide',
  card: 'max-w-[464px]',
} as const

const LINK = 'inline-flex min-h-touch items-center text-ink-2'

export function SiteFooter({
  width = 'page',
  current = false,
}: {
  width?: keyof typeof WIDTHS
  /** The page is the credits themselves. */
  current?: boolean
}) {
  return (
    <footer className="mt-auto border-t border-rule">
      <div className={`mx-auto px-2xl py-md text-meta ${WIDTHS[width]}`}>
        <a
          href={CREDITS_PATH}
          aria-current={current ? 'page' : undefined}
          className={
            current
              ? `${LINK} no-underline`
              : `${LINK} underline underline-offset-3 hover:text-ink`
          }
        >
          {SITE_FOOTER.credits}
        </a>
      </div>
    </footer>
  )
}
