import { AppLink } from './ds/button'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { GALLERY } from './gallery-query'
import { POSTER_SLOT } from './ds/button-class'

/** A visitor's row under a poster of Explorar (#2061): Já vi and Quero ver
 * lead to Entrar, which comes back to the page. Its own chunk: a Dono's
 * Explorar never loads it. */
export function VisitorRow({
  title,
  signIn,
}: {
  title: string
  signIn: string
}) {
  return (
    <div className="-mx-1 mt-auto flex items-center pt-1">
      <AppLink
        href={signIn}
        aria-label={GALLERY.signInSeen(title)}
        className={cx(POSTER_SLOT, 'text-fg-2')}
      >
        <Icon name="eye" size={20} />
      </AppLink>
      <AppLink
        href={signIn}
        aria-label={GALLERY.signInWatch(title)}
        className={cx(POSTER_SLOT, 'ml-auto text-brand-ink')}
      >
        <Icon name="bookmark" size={20} />
      </AppLink>
    </div>
  )
}
