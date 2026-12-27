import { cardLabel } from '@filmes/finder/title-card'
import type { ComponentProps } from 'react'
import { titlePath } from '#/content/paths'
import { AppLink } from './ds/button'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { usePosterImage } from './poster-grid'

/** A title on the one title card (#2718) that opens its page: the poster of
 * a person's page and of a studio's, a country's or a language's (#3817). */
export function TitleLinkCard({
  film,
  priority,
}: {
  film: ComponentProps<typeof FinderCard>['film'] & {
    readonly id: string
    readonly kind?: 'film' | 'show'
  }
  priority: boolean
}) {
  const sizes = usePosterImage()
  return (
    <AppLink
      href={titlePath(film.id, film.kind ?? 'film')}
      aria-label={cardLabel(film)}
      className={CARD_LINK}
    >
      <FinderCard film={film} sizes={sizes} priority={priority} />
    </AppLink>
  )
}
