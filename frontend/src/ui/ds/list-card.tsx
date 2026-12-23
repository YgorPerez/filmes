import { CARD_POSTERS, firstFilms, listDetails } from '@filmes/finder/list-card'
import { AppLink } from './button'
import { Poster } from './poster'

/** A Lista as a card (#2986): the posters of its first films side by side,
 * then its name and how many it has. The place of a film it does not have
 * yet is bare card, which no one takes for a film without a poster, and
 * every card is as tall as the next. */
export function ListCard({
  href,
  list,
  covers,
  priority = false,
}: {
  href: string
  list: Omit<Parameters<typeof listDetails>[0], 'items'> & {
    readonly title: string
    readonly items: readonly { readonly film: string; readonly title: string }[]
  }
  /** Each film's poster, or null. */
  covers: Readonly<Record<string, string | null>>
  /** The first card, whose posters do not wait. */
  priority?: boolean
}) {
  const films = firstFilms(list)
  return (
    <AppLink
      href={href}
      className="flex h-full flex-col overflow-hidden rounded-md border border-line bg-raised text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <div aria-hidden="true" className="grid grid-cols-4 gap-px">
        {Array.from({ length: CARD_POSTERS }, (_, place) => {
          const film = films[place]
          return film ? (
            <Poster
              key={place}
              src={covers[film.film]}
              title={film.title}
              sizes="(min-width: 900px) 100px, (min-width: 720px) 86px, (min-width: 560px) 12vw, 24vw"
              priority={priority}
              className="rounded-none"
            />
          ) : (
            <span key={place} className="aspect-[2/3]" />
          )
        })}
      </div>
      <span className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
        <span className="line-clamp-2 text-title-s break-words">
          {list.title}
        </span>
        <span className="text-caption text-fg-2 tabular-nums">
          {listDetails(list)}
        </span>
      </span>
    </AppLink>
  )
}
