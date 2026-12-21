import { lazy, Suspense, useState, type ReactNode } from 'react'
import { cardActions } from '@filmes/finder/home'
import { buttonClass } from './button-class'
import { cardInfo, seenRating } from '@filmes/finder/title-card'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { Poster } from './poster'
import { cx } from './cx'

type ReleaseCaption = { date: string; originalTitle?: string | null }

/** The Finder's one title card (#1973): the poster with her Já vi (#2151),
 * a thin bar along its bottom edge for what she saw and the episode tag of
 * a series, then the title and the year with the previsto and the IMDb
 * rating. The link around it carries the
 * words (`cardLabel`). A page whose heading already names the title
 * draws it without the caption. */
export function FinderCard({
  film,
  priority = false,
  caption = true,
  heading,
  sizes,
  open,
  release,
}: {
  film: HomeFilm
  priority?: boolean
  caption?: boolean
  heading?: 'h2' | 'h3'
  sizes?: string
  open?: boolean
  release?: ReleaseCaption
}) {
  const facts = cardInfo(film)
  const { percent } = facts
  return (
    <div className="@container title-card flex min-w-0 flex-col gap-1.5">
      <div aria-hidden="true" className="relative">
        <Poster
          src={film.poster}
          title={film.title}
          sizes={
            sizes ??
            '(min-width: 1024px) 160px, (min-width: 640px) 144px, 112px'
          }
          priority={priority}
          fraction={percent > 0 ? percent / 100 : undefined}
          className={cx(
            'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        <span className="absolute bottom-1.5 left-1.5 flex flex-col items-start gap-1">
          {film.episode && (
            <span className="rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums">
              {film.episode.code}
            </span>
          )}
          {film.seen != null && (
            <span className="inline-flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 font-ui text-overline whitespace-nowrap text-fg tabular-nums">
              <Icon name="check" size={12} />
              {seenRating(film.seen)}
            </span>
          )}
        </span>
      </div>
      {caption && (
        <CardCaption
          title={film.title}
          heading={heading}
          facts={facts}
          release={release}
        />
      )}
    </div>
  )
}

function CardCaption({
  title,
  heading,
  facts,
  release,
}: {
  title: string
  heading?: 'h2' | 'h3'
  release?: ReleaseCaption
  facts: ReturnType<typeof cardInfo>
}) {
  const Title = heading ?? 'span'
  const { when, prediction, confidence, imdb } = facts
  return (
    <>
      <Title
        aria-hidden={Title === 'span'}
        className="text-title-s font-semibold leading-tight text-fg wrap-anywhere"
      >
        {title}
      </Title>
      {release?.originalTitle && (
        <span
          aria-hidden="true"
          className="line-clamp-2 text-caption text-fg-2"
        >
          {release.originalTitle}
        </span>
      )}
      <span
        aria-hidden="true"
        data-card-fact
        className="flex flex-wrap gap-x-1.5 text-caption leading-snug text-fg-2 tabular-nums wrap-anywhere"
      >
        {release ? (
          <span>{release.date}</span>
        ) : (
          when && <span className="hidden @min-[6.9rem]:inline">{when}</span>
        )}
        {prediction && (
          <span className="font-semibold text-mark-ink">
            {prediction}
            <span className="hidden @min-[5.8rem]:inline"> · {confidence}</span>
          </span>
        )}
        {imdb && (
          <span
            className={prediction ? 'hidden @min-[4.9rem]:inline' : undefined}
          >
            {imdb}
          </span>
        )}
      </span>
    </>
  )
}

const Sheet = lazy(async () => ({ default: (await import('./sheet')).Sheet }))

type CardMenuProps = {
  label?: string
  playHref?: string
  children?: (close: () => void) => ReactNode
  href: string
  film: HomeFilm
  row: string
}

export function CardMenu({
  href,
  film,
  row,
  playHref,
  children,
  label,
}: CardMenuProps) {
  const [open, setOpen] = useState(false)
  const actions = cardActions(film, row)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="absolute top-0 right-0 grid size-12 cursor-pointer place-items-center rounded-round text-fg focus-visible:outline-2 focus-visible:outline-fg"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          setOpen(true)
        }}
        aria-label={label ?? 'Opções: ' + film.title}
      >
        <span className="grid size-8 place-items-center rounded-round bg-canvas hover:bg-sunken">
          <Icon name="more" size={20} />
        </span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <Sheet open dark title={film.title} onClose={() => setOpen(false)}>
            <div className="flex flex-col gap-2">
              <a
                data-reload
                className={cx(
                  buttonClass({ variant: 'secondary' }),
                  'min-h-12',
                )}
                href={href}
              >
                {actions.details}
              </a>
              {actions.play && playHref && (
                <a
                  data-reload
                  className={cx(
                    buttonClass({ variant: 'primary' }),
                    'min-h-12',
                  )}
                  href={playHref}
                >
                  {actions.play}
                </a>
              )}
              {children?.(() => setOpen(false))}
            </div>
          </Sheet>
        </Suspense>
      )}
    </>
  )
}
