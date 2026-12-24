import { titleWord } from '@filmes/engine/title-word'
import type { FilmPage, FilmPageViewer } from '@filmes/engine'
import type { ReactNode } from 'react'
import { FILM_PAGE } from './film-declared'
import { FactsAgeRating } from './film-details'
import { FilmHeader } from './ds/film-header'
import { scoreOf, strongestLine } from '#/content/player-details'
import { AppLink } from './ds/button'
import { signInPath, titlePath } from '#/content/paths'
import { buttonClass, HEAD_COLUMN } from './ds/button-class'
import { FilmTrailer } from './film-trailer'
import { FilmPlayer } from './film-watch'
import { PlayIcon } from './ds/icons'

const factsOf = (page: FilmPage) =>
  [
    // What the title is, for an anime (#3188), and a series' seasons.
    ...(page.anime
      ? [
          titleWord(page),
          ...(page.seasons.length
            ? [FILM_PAGE.seasons(page.seasons.length)]
            : []),
        ]
      : []),
    ...(page.year
      ? [
          page.kind === 'show'
            ? FILM_PAGE.years(page.year, page.endYear)
            : String(page.year),
        ]
      : []),
    ...(page.duration
      ? [
          page.kind === 'show'
            ? FILM_PAGE.episodeLength(page.duration)
            : page.duration,
        ]
      : []),
    ...(page.genres.length > 0 ? [page.genres.join(', ')] : []),
  ].join(' · ')

/** What the page's header shows of the film. */
const headerFilm = (page: FilmPage) => ({
  title: page.title,
  originalTitle: page.originalTitle,
  facts: factsOf(page),
  posterUrl: page.poster,
  fraction: page.viewer?.playbackFraction,
  backdropUrl: page.details.backdrop,
  imdb: page.imdbRating,
  imdbVotes: FILM_PAGE.votes(page.votesText),
  imdbHref: page.imdbUrl,
  // Once she rated the film, her Nota says it; the prediction goes (#1422).
  predicted: page.viewer?.rating
    ? null
    : (page.viewer?.predicted?.value ?? null),
  predictedConfidence: page.viewer?.predicted?.confidence ?? null,
})

/** The page's first screen (#2948): the art, the title, the facts and the
 * two Notas, then Assistir, her marks and her stars. */
export function FilmHead({
  page,
  heading,
  top,
  column,
  children,
}: {
  page: FilmPage
  /** The title's: `h1` on the page, `h2` in the sheet. */
  heading: 'h1' | 'h2'
  /** The page's top row. */
  top?: ReactNode
  /** The page's column, where the art runs as wide as the window; a
   * sheet's art runs past the gutter around it. */
  column?: string
  /** What she does with the title. */
  children?: ReactNode
}) {
  return (
    <FilmHeader
      as={heading}
      bleed={column === undefined}
      column={column}
      top={top}
      trailer={column !== undefined && <FilmTrailer page={page} />}
      film={headerFilm(page)}
      badge={<FactsAgeRating details={page.details} />}
    >
      {children}
    </FilmHeader>
  )
}

/** What the player tells about the film: its facts, her Nota or else her
 * Nota prevista (#2050) and her strongest Evidência (#2052) for the pause
 * screen. */
function playerDetails(
  page: FilmPage,
  viewer: NonNullable<FilmPage['viewer']>,
) {
  const { ageRating, convertedRating, backdrop } = page.details
  return {
    ...page,
    backdrop,
    ageRating: ageRating ?? convertedRating?.rating,
    score: scoreOf(viewer),
    evidence: strongestLine(viewer),
  }
}

/** In place of Assistir, when none of her Casas may play (#2610). */
const PLAYBACK_OFF = 'A reprodução não está liberada nas suas Casas.'

type FilmWatchProps = {
  page: FilmPage
  /** The title's own page (an address to share), with its ⋯. */
  paged: boolean
  /** The ⋯, or the place under her marks in a sheet, where the player puts
   * what is not Assistir. */
  extras?: HTMLElement | null
}

/** Assistir, or why none of her Casas plays the film. */
export function FilmWatch(props: FilmWatchProps) {
  const { page } = props
  if (page.kind === 'show') return null
  if (page.viewer?.playbackOff)
    return <p className="text-body-m text-fg-2">{PLAYBACK_OFF}</p>
  if (page.viewer === null)
    return (
      <AppLink
        href={signInPath(titlePath(page.id, 'film'))}
        className={buttonClass({ size: 'lg', className: HEAD_COLUMN })}
      >
        <PlayIcon />
        Assistir
      </AppLink>
    )
  return <FilmPlayback {...props} viewer={page.viewer} />
}

function FilmPlayback({
  page,
  paged,
  extras,
  viewer,
}: FilmWatchProps & { viewer: FilmPageViewer }) {
  if (!viewer.playbackPosition)
    return (
      <details>
        <summary
          className={buttonClass({
            variant: 'secondary',
            size: 'lg',
            className: `list-none ${HEAD_COLUMN}`,
          })}
        >
          <PlayIcon />
          Assistir
        </summary>
        <div className="flex flex-col items-start gap-3 pt-3">
          <p className="text-body-m">
            Nenhuma fonte de reprodução ativa. Verifique o serviço de debrid na
            sua Casa.
          </p>
          <AppLink
            href="/casas"
            className={buttonClass({ variant: 'secondary' })}
          >
            Abrir Casas
          </AppLink>
        </div>
      </details>
    )
  return (
    <FilmPlayer
      key={page.id}
      fullWidth
      extras={extras}
      extrasLook={paged ? 'menu' : 'column'}
      resumeNow={
        paged &&
        typeof window !== 'undefined' &&
        window.location.hash === '#continuar'
      }
      film={page.id}
      details={playerDetails(page, viewer)}
      person={viewer.person}
      {...viewer.playbackPosition}
    />
  )
}
