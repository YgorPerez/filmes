import { ratingText } from './ds/nota'
import { weekdayDate, shortDate } from './dates'
import { AppLink } from './ds/button'
import type { ReactNode } from 'react'
import { watchedPath, type ReactionAnswer } from '#/content/reaction-form'
import type { WatchedCard, WatchedRow } from '#/platform/feed'
import { Icon } from './ds/icons'
import { PosterCard } from './ds/poster-card'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { MoreButton, type MorePages } from './more-button'
import { WATCHED } from './social-labels'
import type { PublicCommentJson, WatchedMarkPage } from '@filmes/engine'
import { filmPath } from '#/content/releases-address'
import type { ReactionsData } from '#/platform/reactions'
import { Choices } from './ds/field'
import { Notice } from './ds/notice'
import { Poster } from './ds/poster'
import { SkeletonText } from './ds/skeleton'
import { FlagDialog, ModerationDialog } from './comment-thread'
import { REASON_OPTIONS, MODERATION, targetSubject } from './flag-reasons'
import { Reactions } from './reactions'
import { REACTIONS } from './diary-text'
import { SocialPage } from './social-page'

const WATCHED_PAGE = {
  /** The way back: her Perfil, where the film is in "Já viu". */
  back: (name: string) => `Perfil de ${name}`,
  /** The line under the title. */
  lead: (name: string, kind: 'film' | 'show') =>
    `${name} viu ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  marks: 'O que marcou',
  rating: (n: number) => `Nota ${ratingText(n)}`,
  night: (day: string) => `Numa Sessão em ${weekdayDate(day)}`,
  /** Neither a Nota nor a Sessão: a Já visto alone. */
  seen: 'Viu, sem nota',
} as const

// What she watched outside the Diário (#1681, map #1676): every film of a
// Perfil whose switch is on, with her Nota. On the Feed, "Também viram"
// sits under the timeline: one row of posters per Pessoa she follows, her
// newest first, and "Beto viu mais 812 filmes" to the rest on her Perfil.
// On the Perfil, "Já viu" is a grid of posters after the Diário, a page at
// a time. Each poster opens her mark of the film (`/u/<slug>/viu/<id>`,
// #1682), with a badge when someone hearted or commented it.

/** One film she watched: the poster, the title, her Nota (or the year)
 * and the badge of its Curtidas and comments. */
function WatchedFilmCard({
  handle,
  film,
}: {
  handle: string
  film: WatchedCard
}) {
  const { counts } = film
  return (
    <PosterCard
      href={watchedPath(handle, film.film)}
      film={{ title: film.title, year: film.year, posterUrl: film.poster }}
      facts={
        film.rating === null
          ? film.year === null
            ? ''
            : String(film.year)
          : WATCHED.rating(film.rating)
      }
      badge={
        counts && (
          <>
            <Icon name="heart" size={14} />
            <span aria-hidden="true">{counts.hearts + counts.comments}</span>
            <span className="sr-only">
              {WATCHED.reactions(counts.hearts, counts.comments)}
            </span>
          </>
        )
      }
    />
  )
}

/** "Também viram" under the Feed's timeline: nothing without a row. */
export function AlsoWatched({ rows }: { rows: readonly WatchedRow[] }) {
  if (rows.length === 0) return null
  return (
    <section
      aria-labelledby="tambem-viram"
      className="flex flex-col gap-6 pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="tambem-viram" className="text-overline text-fg-2 uppercase">
          {WATCHED.alsoWatched.title}
        </h2>
        <p className="text-body-m text-fg-2">{WATCHED.alsoWatched.lead}</p>
      </div>
      {rows.map((row) => (
        <div key={row.person.handle} className="flex flex-col gap-2">
          <ShelfRow title={row.person.name}>
            {row.films.map((film) => (
              <ShelfItem key={film.film}>
                <WatchedFilmCard handle={row.person.handle} film={film} />
              </ShelfItem>
            ))}
          </ShelfRow>
          {row.total > row.films.length && (
            <AppLink
              href={`/u/${encodeURIComponent(row.person.handle)}#ja-viu`}
              className="tap-target self-start text-body-m text-fg underline underline-offset-3"
            >
              {WATCHED.alsoWatched.more(
                row.person.name,
                row.total - row.films.length,
              )}
            </AppLink>
          )}
        </div>
      ))}
    </section>
  )
}

/** The Perfil's "Já viu": the grid of her films, how many there are and
 * the button to the next page; `note` instead when there is nothing to
 * show but something to say (her own switch off). */
export function ProfileWatched({
  handle,
  films,
  total,
  hasMore,
  more,
  note,
}: {
  handle: string
  films: readonly WatchedCard[]
  total: number
  hasMore: boolean
  more?: MorePages
  note?: ReactNode
}) {
  if (films.length === 0 && note === undefined) return null
  return (
    <section
      id="ja-viu"
      aria-labelledby="ja-viu-titulo"
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <h2
        id="ja-viu-titulo"
        className="flex items-baseline justify-between gap-2 px-1 text-overline text-fg-2 uppercase"
      >
        {WATCHED.section.title}
        {total > 0 && (
          <span className="text-caption normal-case tabular-nums">
            {WATCHED.section.count(total)}
          </span>
        )}
      </h2>
      {films.length === 0 ? (
        <p className="text-body-m text-fg-2">{note}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
          {films.map((film) => (
            <li key={film.film}>
              <WatchedFilmCard handle={handle} film={film} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && more && (
        <MoreButton
          more={more}
          words={WATCHED.section.pages}
          onMore={more.more}
        />
      )}
    </section>
  )
}

// `/u/<handle>/viu/<film>` (#1682, map #1676): one film of her Perfil's
// "Já viu", open to whoever sees it there. The way back to her Perfil,
// the film (its poster and title open its page for whoever is logged in,
// as on the Diário entry's page), what she marked (her Nota, each Sessão
// night), then its Curtidas and comments. Anyone else logged in can
// Denunciar the mark, an admin Ocultar it; an Oculto mark shows to her and
// the admins with the notice.

export function WatchedScreen({
  mark,
  cover = null,
  viewer = null,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  mark: WatchedMarkPage
  /** The film's poster. */
  cover?: string | null
  /** The logged-in Pessoa, and whether an admin; null for nobody. */
  viewer?: { person: string; admin: boolean } | null
  /** Null when they could not be read. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  const linked = viewer !== null
  const back = watchedPath(mark.handle, mark.film)
  return (
    <SocialPage
      title={<FilmTitle mark={mark} linked={linked} />}
      lead={WATCHED_PAGE.lead(mark.name, mark.kind)}
      back={{
        href: `/u/${encodeURIComponent(mark.handle)}`,
        label: WATCHED_PAGE.back(mark.name),
      }}
    >
      {cover && <FilmCover mark={mark} cover={cover} linked={linked} />}
      <article className="flex flex-col gap-4">
        {mark.hidden && (
          <Notice tone="alert">
            {REACTIONS.hidden(shortDate(mark.hidden.on), mark.hidden.reason)}
          </Notice>
        )}
        <Marks mark={mark} />
        <MarkModeration mark={mark} viewer={viewer} back={back} />
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={back}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** Her Nota and each Sessão night; a bare Já visto says so. */
function Marks({ mark }: { mark: WatchedMarkPage }) {
  const lines = [
    ...(mark.rating === null ? [] : [WATCHED_PAGE.rating(mark.rating)]),
    ...mark.nights.map(WATCHED_PAGE.night),
  ]
  return (
    <ul
      aria-label={WATCHED_PAGE.marks}
      className="flex flex-col gap-1 font-ui text-body-m text-fg tabular-nums"
    >
      {(lines.length === 0 ? [WATCHED_PAGE.seen] : lines).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

/** Denunciar for anyone else logged in; Ocultar too for an admin, unless
 * it is hidden already. Nothing on her own mark. */
function MarkModeration({
  mark,
  viewer,
  back,
}: {
  mark: WatchedMarkPage
  viewer: { person: string; admin: boolean } | null
  back: string
}) {
  if (viewer === null || viewer.person === mark.handle) return null
  const subject = targetSubject(mark.target, mark.name)
  const { hide } = MODERATION
  return (
    <div className="-ml-2 flex flex-wrap gap-1">
      <FlagDialog target={mark.target} subject={subject} back={back} />
      {viewer.admin && !mark.hidden && (
        <ModerationDialog
          values={{ acao: 'ocultar-item', alvo: mark.target }}
          open={hide.open}
          title={hide.title(subject)}
          lead={hide.lead}
          back={back}
          submit={hide.confirm}
          sending={hide.sending}
          danger
        >
          <Choices
            legend={hide.reason}
            name="motivo"
            options={REASON_OPTIONS}
            required
          />
        </ModerationDialog>
      )}
    </div>
  )
}

/** The film's title, a link to its page for whoever is logged in. */
function FilmTitle({
  mark,
  linked,
}: {
  mark: WatchedMarkPage
  linked: boolean
}) {
  if (!linked) return mark.title
  return (
    <AppLink
      href={filmPath(mark.film)}
      className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
    >
      {mark.title}
    </AppLink>
  )
}

/** The film's poster, a link to its page too when the title is one. */
function FilmCover({
  mark,
  cover,
  linked,
}: {
  mark: WatchedMarkPage
  cover: string
  linked: boolean
}) {
  if (!linked)
    return (
      <Poster
        src={cover}
        title={mark.title}
        sizes="160px"
        priority
        className="w-28 min-[560px]:w-40"
      />
    )
  return (
    // The title above is the link a screen reader hears.
    <AppLink
      href={filmPath(mark.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="block w-28 min-[560px]:w-40"
    >
      <Poster src={cover} title={mark.title} sizes="160px" priority />
    </AppLink>
  )
}

/** The page while it loads: the title, its line and the marks. */
export function WatchedSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="65%" />} busy>
      <div className="flex flex-col">
        <SkeletonText width="40%" className="text-caption" />
        <SkeletonText width="30%" />
      </div>
    </SocialPage>
  )
}
