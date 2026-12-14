import { AppLink } from '#/ui/app-link'
import { signInPath } from '#/content/login-back'
import { buttonClass } from './ds/button-class'
import { FILM_PAGE } from './film-page.copy'
import { SECTION_IDS, type FilmSection } from './film-sections'
import { useHydrated } from './kit/mutation-submit'
import { ShareButton } from './kit/share-button'

// What the film's page has that the Galeria's sheet does not (#1175):
// under the title, the shortcuts to its sections and the share button;
// and, for whoever opens it without a Conta, the way in where her own part
// would be. All of it works without the JavaScript: the shortcuts are
// anchors, the share button is then a field with the link, and each action
// is a link to `/entrar`, which comes back to the page.

const SHORTCUT =
  'inline-flex min-h-11 items-center rounded-sm px-2 text-control-s text-brand-ink no-underline underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The link to select by hand, while there is no JavaScript to share or
 * copy it. */
function ShareField({ url }: { url: string }) {
  return (
    <label className="flex basis-full flex-col gap-1 text-caption text-fg-2">
      {FILM_PAGE.shareField}
      <input
        readOnly
        value={url}
        className="min-h-11 w-full rounded-md border border-line-strong bg-raised px-3 text-body-m text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      />
    </label>
  )
}

/** Under the title: a shortcut to each section the page has, and
 * Compartilhar with the page's address (the system's sheet, or the copy
 * where the browser has none). */
export function FilmShortcuts({
  sections,
  url,
  title,
}: {
  sections: readonly FilmSection[]
  /** The page's whole address. */
  url: string
  /** The film's title, which the share sheet says. */
  title: string
}) {
  const hydrated = useHydrated()
  return (
    <div className="-mt-4 flex flex-wrap items-start gap-x-2 gap-y-1">
      {sections.length > 0 && (
        <nav aria-label={FILM_PAGE.shortcuts}>
          <ul className="-ml-2 flex flex-wrap">
            {sections.map((section) => (
              <li key={section}>
                <AppLink href={`#${SECTION_IDS[section]}`} className={SHORTCUT}>
                  {FILM_PAGE.sections[section]}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {hydrated ? (
        <div className="ml-auto">
          <ShareButton
            url={url}
            title={title}
            text={title}
            className={buttonClass({ variant: 'secondary' })}
          />
        </div>
      ) : (
        <ShareField url={url} />
      )}
    </div>
  )
}

/** Where her own part would be, for whoever has no Conta: Entrar, and
 * each thing an account does with the film, saying what it does; every one
 * leads to `/entrar` and back to this page (`back`, its path). */
export function FilmSignIn({
  back,
  kind,
}: {
  back: string
  kind: 'film' | 'show'
}) {
  const { signIn } = FILM_PAGE
  const href = signInPath(back)
  return (
    <section
      aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4"
    >
      <p className="max-w-[60ch] text-body-m text-pretty">
        {signIn.lead[kind]}
      </p>
      <AppLink
        href={href}
        className={buttonClass({ className: 'sm:self-start' })}
      >
        {signIn.enter}
      </AppLink>
      <ul className="grid gap-2 min-[560px]:grid-cols-3">
        {signIn.actions.map((action) => (
          <li key={action.label}>
            <AppLink
              href={href}
              className="flex h-full min-h-11 flex-col gap-0.5 rounded-md border border-line bg-canvas px-3 py-2.5 text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="text-control-m">{action.label}</span>
              <span className="text-caption text-pretty text-fg-2">
                {action.does[kind]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
