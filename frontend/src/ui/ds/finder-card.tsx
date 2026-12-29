import { STAR_SCALE } from '@filmes/finder/stars'
import {
  airingText,
  cardInfo,
  newSeasonText,
  type SeenMark,
} from '@filmes/finder/title-card'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { Poster } from './poster'
import { cx } from './cx'
import { Stars } from './stars'

/** The link around a card: the whole card opens the title. */
export const CARD_LINK =
  'group block rounded-md font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink'

type ReleaseCaption = {
  date: string
  /** Where it opens: the cinema, a service, or what it is (#4084). */
  place?: string
}

type FinderCardProps = {
  film: HomeFilm
  priority?: boolean
  wide?: boolean
  caption?: boolean
  heading?: 'h2' | 'h3'
  sizes?: string
  open?: boolean
  /** A `CardMenu` stands beside the title: leaves it the room. */
  menu?: boolean
  release?: ReleaseCaption
  /** Over the poster's upper corner: the one thing the card must not
   * lose (Escolha do app, Novo). */
  seal?: string
}

/** The Finder's one title card (#1973), on every screen since #2718: the poster with her Já vi (#2151),
 * a thin bar along its bottom edge for what she saw and the episode tag of
 * a series, then the caption (#2940). The link around it carries the
 * words (`cardLabel`). A page whose heading already names the title
 * draws it without the caption. */
export function FinderCard(props: FinderCardProps) {
  const {
    film,
    wide = false,
    caption = true,
    heading,
    menu = false,
    release,
  } = props
  const facts = cardInfo(film)
  const airing = film.airing && airingText(film.airing)
  return (
    <div className="@container title-card flex min-w-0 flex-col gap-1.5">
      <CardPoster {...props} facts={facts} />
      {caption && (
        <CardCaption
          title={film.title}
          secondTitle={
            wide ? facts.episodeLabel || undefined : film.secondTitle
          }
          year={wide ? undefined : (newSeasonText(film) ?? film.year)}
          menu={menu}
          heading={heading}
          wide={wide}
          facts={facts}
          release={
            airing ? { date: airing.when, place: airing.source } : release
          }
        />
      )}
    </div>
  )
}

function CardPoster({
  film,
  wide,
  sizes,
  priority,
  open,
  seal,
  facts,
}: FinderCardProps & { facts: ReturnType<typeof cardInfo> }) {
  const { percent } = facts
  return (
    <div aria-hidden="true" className="relative">
      <Poster
        src={wide ? film.backdrop || film.poster : film.poster}
        title={film.title}
        sizes={
          wide
            ? '288px'
            : (sizes ??
              '(min-width: 1024px) 160px, (min-width: 640px) 144px, 112px')
        }
        priority={priority}
        fraction={percent > 0 ? percent / 100 : undefined}
        className={cx(
          // Until its page comes (`early-press-script.ts`). Not `:active`, which a drag leaves on the link.
          'transition-[scale,opacity] duration-(--duration-state) ease-(--ease-house) group-data-going:opacity-60 motion-safe:group-data-going:scale-[0.98] motion-safe:group-data-pressed:scale-[0.98]',
          wide && 'aspect-video',
          open && 'outline-2 outline-offset-2 outline-brand-ink',
        )}
      />
      {seal && (
        <span className="absolute top-1.5 left-1.5 rounded-xs bg-mark px-1.5 py-0.5 font-ui text-overline text-on-mark">
          {seal}
        </span>
      )}
      <span className="absolute right-1.5 bottom-1.5 left-1.5 flex flex-col items-start gap-1">
        {!wide && facts.episodeLabel && (
          <span className="rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums">
            {facts.episodeLabel}
          </span>
        )}
        {film.seen != null && <SeenSeal mark={film.seen} />}
      </span>
    </div>
  )
}

/** Her Já vi over the poster's foot: her Nota in stars, or a check for a
 * title she saw without one (#2964). Every length is of its text's size, and
 * the text stops growing where the poster's width (the `@container` around
 * it) ends (#3180). */
export function SeenSeal({ mark }: { mark: SeenMark }) {
  return (
    <span
      className="inline-flex h-[1.75em] items-center rounded-sm bg-canvas text-title-s text-fg"
      style={{
        fontSize: 'min(var(--text-title-s), 19cqi)',
        paddingInline: '0.5em',
      }}
    >
      {mark === 'seen' ? (
        <Icon name="check" className="size-[1.125em]" />
      ) : (
        <Stars rating={mark} className="[&_svg]:size-[1.25em]" />
      )}
    </span>
  )
}

/** Each chosen name takes at most one line, then the year and one score (#2940):
 * the Nota prevista, or the IMDb rating where there is none.
 * A narrow card leaves "pra você"
 * out, and the narrowest the year; a score that still does not fit drops off
 * the line whole. */
function CardCaption({
  wide,
  title,
  secondTitle,
  year,
  heading,
  facts,
  release,
  menu,
}: {
  title: string
  secondTitle?: string
  /** Or the season the card stands for. */
  year?: number | string | null
  heading?: 'h2' | 'h3'
  release?: ReleaseCaption
  wide: boolean
  facts: ReturnType<typeof cardInfo>
  menu: boolean
}) {
  const Title = heading ?? 'span'
  return (
    <div
      data-card-caption=""
      className={cx('flex flex-col gap-0.5', wide && 'min-h-11')}
    >
      <Title
        aria-hidden={Title === 'span'}
        className={cx(
          'truncate text-title-s font-semibold leading-tight text-fg',
          menu && 'pr-6',
        )}
      >
        {title}
      </Title>
      {secondTitle && (
        <span
          aria-hidden={Title === 'span'}
          className="truncate text-caption text-fg-2"
        >
          {secondTitle}
        </span>
      )}
      {!wide && <CardFacts year={year} release={release} facts={facts} />}
      {release?.place && (
        <span aria-hidden="true" className="truncate text-caption text-fg-2">
          {release.place}
        </span>
      )}
    </div>
  )
}

function CardFacts({
  year,
  release,
  facts,
}: {
  year?: number | string | null
  release?: ReleaseCaption
  facts: ReturnType<typeof cardInfo>
}) {
  const { prediction, imdb } = facts
  return (
    <span
      aria-hidden="true"
      data-card-fact
      className="flex h-lh flex-wrap gap-x-2 overflow-hidden text-caption text-fg-2 tabular-nums"
    >
      {release ? (
        <span>{release.date}</span>
      ) : (
        year && <span className="hidden @min-[5.25rem]:inline">{year}</span>
      )}
      {prediction === undefined ? (
        imdb && <span>{imdb}</span>
      ) : (
        <span className="inline-flex gap-1 font-semibold text-mark-ink">
          <Stars rating={prediction} predicted />
          <span className="hidden @min-[8.5rem]:inline">
            {STAR_SCALE.forYou}
          </span>
        </span>
      )}
    </span>
  )
}
