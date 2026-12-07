import { useState } from 'react'
import { mergeClasses } from './kit/class-merge'

// A streaming service's logo (#938), wherever a service shows: the Casa's
// Serviços, Só o que temos and Onde assistir. The logo is TMDB's image;
// one TMDB has none for, or that fails to load (a recording's made-up
// path, a blocked request), is the service's initials on surface-2, so a
// toggle never shows a broken image. An image that failed before the page
// hydrated fires no `error` for React: the ref looks at it then. The
// initials are drawn by CSS (`data-initials`), not text: a row's name is
// written beside them, and the labelled one says the name instead.

/** Up to two initials: the first letter of the first two words. */
export const initialsOf = (name: string) =>
  name
    .split(/[\s+]+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

/** The image failed: complete, with nothing drawn. */
const broken = (image: HTMLImageElement) =>
  image.complete && image.naturalWidth === 0

export function ServiceLogo({
  name,
  logo,
  labelled = false,
  className,
}: {
  name: string
  logo: string | null
  /** Its name is its accessible text: no written name goes beside it. */
  labelled?: boolean
  /** The size, `size-8` by default. */
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const box = mergeClasses(
    'size-8 shrink-0 rounded-case border border-rule',
    className,
  )
  if (logo === null || failed)
    return (
      <span
        {...(labelled
          ? { role: 'img', 'aria-label': name }
          : { 'aria-hidden': true })}
        data-logo="initials"
        data-initials={initialsOf(name)}
        className={mergeClasses(
          box,
          'inline-flex items-center justify-center bg-surface-2 font-display text-avatar leading-none font-semibold text-ink before:content-[attr(data-initials)]',
        )}
      />
    )
  return (
    <img
      ref={(image) => {
        if (image !== null && broken(image)) setFailed(true)
      }}
      src={logo}
      alt={labelled ? name : ''}
      loading="lazy"
      width={32}
      height={32}
      onError={() => setFailed(true)}
      className={mergeClasses(box, 'object-cover')}
    />
  )
}
