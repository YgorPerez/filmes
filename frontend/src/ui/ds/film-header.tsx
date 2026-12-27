import { FilmIdentity } from '@filmes/finder/screens'
import { evidenceInStars } from '@filmes/engine/star-wording'
import { predictedCaption } from '@filmes/finder/stars'
import { AppLink } from './button'
import { HEAD_COLUMN } from './button-class'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { Poster } from './poster'
import { formatNota } from './nota'
import { Skeleton, SkeletonText } from './skeleton'
import { Icon } from './icons'
import { Stars } from './stars'

// The first screen of a title's page (#986, #2948; DESIGN.md, Cabeçalho do filme): the poster beside the title, both
// from the same line, the original title when it differs, a line of facts, then the two Notas with their source: the
// IMDb's, out of 10, and the one the app predicts for whoever looks, in stars and in amber ("pra você", #2939). What
// she does with the title follows inside it (`children`): Assistir, then her marks and her stars.
//
// The still runs edge to edge. On a phone it fades into the room before the title starts, so a title of any length
// reads on the room's own tone; on the page, from 58rem, it fills the band and thins out to the left, where the words
// stand, as Início's hero (#2943). Both are the tone transitions DESIGN.md allows (The No Shadow Rule). The sizes follow
// the header's own box (container queries), so the desktop's side sheet keeps the phone's.

type FilmHeaderFilm = {
  title: string
  originalTitle?: string | null
  /** "1994 · 2h 22 · Drama" */
  facts: string
  /** "No Brasil: 1 ago 2019 nos cinemas" (#3812). */
  brazil?: string
  fraction?: number
  posterUrl?: string | null
  /** A wide still from the film, behind the head. */
  backdropUrl?: string | null
  imdb?: number | null
  /** "2,9 mi votos" */
  imdbVotes?: string | null
  /** The IMDb's page, which the IMDb's Nota opens. */
  imdbHref?: string | null
  predicted?: number | null
  /** How sure the Nota prevista is, 0 to 1 (#1702). */
  predictedConfidence?: number | null
}

/** The IMDb's note, out of 10, which leads to its page. */
function Imdb({
  value,
  label,
  href,
}: {
  value: number
  label: string
  href?: string | null
}) {
  const body = (
    <>
      <span className="text-title-m tabular-nums">{formatNota(value)}</span>
      <span className="text-caption text-fg-2">{label}</span>
    </>
  )
  if (!href) return <div className="flex flex-col">{body}</div>
  return (
    <AppLink
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="-m-1 flex min-h-11 flex-col rounded-sm p-1 text-fg no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      {body}
    </AppLink>
  )
}

/** The still behind the head. `below` leaves the page's top row on the room. */
function Backdrop({ src, below }: { src: string; below: boolean }) {
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      data-testid="film-backdrop"
      decoding="async"
      fetchPriority="high"
      className={cx(
        'film-still absolute inset-x-0 -z-10 w-full object-cover',
        below ? 'top-13 @min-[58rem]/head:top-0' : 'top-0',
      )}
    />
  )
}

/** IMDb's note and the Nota prevista, when there is either. */
function Scores({ film }: { film: FilmHeaderFilm }) {
  if (film.imdb == null && film.predicted == null) return null
  return (
    <div className="flex gap-5 pt-3">
      {film.imdb != null && (
        <Imdb
          value={film.imdb}
          label={film.imdbVotes ? `IMDb · ${film.imdbVotes}` : 'IMDb'}
          href={film.imdbHref}
        />
      )}
      {film.predicted != null && (
        <div className="flex flex-col">
          <Stars
            rating={film.predicted}
            predicted
            confidence={film.predictedConfidence}
            className="text-title-m"
          />
          <span aria-hidden="true" className="text-caption text-fg-2">
            {predictedCaption(film.predictedConfidence)}
          </span>
        </div>
      )}
    </div>
  )
}

type FilmHeaderProps = {
  film: FilmHeaderFilm
  /** The way back and the rare actions, over the art. */
  top?: ReactNode
  /** Over the still, on a wide page. */
  trailer?: ReactNode
  /** Assistir, her marks and her stars. */
  children?: ReactNode
  /** The age rating's seal, beside the facts. */
  badge?: ReactNode
  /** The title's heading: `h1` on a page, `h2` inside a sheet. */
  as?: 'h1' | 'h2'
  /** Run the backdrop past the parent's 16px gutter: a sheet's. */
  bleed?: boolean
  /** Around the poster's picture: the button that opens it (#3495). */
  poster?: (picture: ReactNode) => ReactNode
  /** Around the words: the page's column, when the header is as wide as
   * the window. */
  column?: string
}

/** The poster and the words; what follows runs under both on a phone, and
 * beside the poster on a wide page. */
const GRID =
  'grid grid-cols-[7.5rem_minmax(0,1fr)] content-start items-start gap-4 @min-[35rem]/head:grid-cols-[11.25rem_minmax(0,1fr)] @min-[58rem]/head:grid-cols-[14rem_minmax(0,1fr)] @min-[58rem]/head:gap-x-8 @min-[58rem]/head:*:max-w-136'

/** Under a phone's art; on a wide page, over it. */
const UNDER_ART =
  'pt-28 @min-[35rem]/head:pt-44 @min-[58rem]/head:min-h-112 @min-[58rem]/head:pt-10'

/** With no art, a step under the page's top row. */
const NO_ART = 'pt-3 @min-[58rem]/head:pt-10'

/** Beside the poster; once a player opens in it, a row of its own, from
 * margin to margin. */
const REST =
  'col-span-2 flex min-w-0 flex-col gap-group @min-[58rem]/head:col-span-1 @min-[58rem]/head:col-start-2 @min-[58rem]/head:has-[[data-playing]]:col-span-2 @min-[58rem]/head:has-[[data-playing]]:col-start-1 @min-[58rem]/head:has-[[data-playing]]:row-start-3 @min-[58rem]/head:has-[[data-playing]]:max-w-none'

export function FilmHeader({
  film,
  top,
  trailer,
  children,
  badge,
  as: Heading = 'h1',
  bleed = false,
  poster,
  column,
}: FilmHeaderProps) {
  const backdrop = film.backdropUrl ?? null
  return (
    <header
      className={cx(
        '@container/head relative isolate font-ui text-fg',
        // The player at the top of an upright phone (#3654) is fixed to the
        // screen, not to a container, and over what scrolls under it.
        'has-[[data-stuck]]:z-10 has-[[data-stuck]]:[container-type:normal]',
        bleed && '-mx-4 px-4',
      )}
    >
      {backdrop !== null && <Backdrop src={backdrop} below={!!top} />}
      {backdrop !== null && trailer}
      <div className={column}>
        {top}
        <div className={cx(GRID, backdrop === null ? NO_ART : UNDER_ART)}>
          <Poster
            src={film.posterUrl}
            fraction={film.fraction}
            title={film.title}
            sizes="(min-width: 928px) 224px, (min-width: 600px) 180px, 120px"
            priority
            frame={poster}
            className="border border-line @min-[58rem]/head:row-span-2"
          />
          <FilmIdentity film={film} heading={Heading} badge={badge}>
            {film.brazil && (
              <p className="pt-1 text-caption text-fg-2">{film.brazil}</p>
            )}
            <Scores film={film} />
          </FilmIdentity>
          {children && <div className={REST}>{children}</div>}
        </div>
      </div>
    </header>
  )
}

/** The head while the title comes, with the room of what she does with it. */
export function FilmHeaderSkeleton({
  top,
  column,
}: Pick<FilmHeaderProps, 'top' | 'column'>) {
  return (
    <div className="@container/head">
      <div className={column}>
        {top}
        <div aria-hidden="true" className={cx(GRID, UNDER_ART)}>
          <Skeleton
            shape="md"
            className="aspect-[2/3] @min-[58rem]/head:row-span-2"
          />
          <div className="flex flex-col">
            <SkeletonText width="90%" className="text-display" />
            <SkeletonText width="70%" className="mt-2 text-caption" />
            <div className="mt-3 flex gap-5">
              <Skeleton className="h-10 w-16" />
              <Skeleton className="h-10 w-16" />
            </div>
          </div>
          <div className={REST}>
            <div className={HEAD_COLUMN}>
              <Skeleton shape="md" className="h-control-lg" />
            </div>
            <div className={cx('grid grid-cols-2 gap-2', HEAD_COLUMN)}>
              <Skeleton shape="md" className="h-control" />
              <Skeleton shape="md" className="h-control" />
            </div>
            <SkeletonText width="5rem" className="text-control-m" />
            <Skeleton shape="md" className="h-11 max-w-70" />
          </div>
        </div>
      </div>
    </div>
  )
}

// The film row (#986): a film in a list (a search result, the Diário, a Sessão's films, a friend's activity). A small
// poster, the title, a line of facts and, when there is one, a line that says why (the engine's words, never
// rewritten here). The end holds one thing: the Nota prevista, an action, or the chevron that says the row opens a
// page.

export function FilmRow({
  title,
  facts,
  reason,
  posterUrl,
  predicted,
  href,
  end,
}: {
  title: string
  /** "1994 · Frank Darabont · 2h 22" */
  facts?: string
  /** One line from the engine, as it wrote it. */
  reason?: string
  posterUrl?: string | null
  predicted?: number | null
  href?: string
  /** An action at the end, in place of the chevron. */
  end?: ReactNode
}) {
  const body = (
    <RowBody
      title={title}
      facts={facts}
      reason={reason}
      posterUrl={posterUrl}
      predicted={predicted}
    />
  )
  const row = 'flex min-h-[100px] items-start gap-3 py-2.5 font-ui text-fg'
  if (href === undefined)
    return (
      <div className={row}>
        {body}
        {end && <div className="shrink-0 self-center">{end}</div>}
      </div>
    )
  return (
    <div className={row}>
      <AppLink
        href={href}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        {body}
        {end === undefined && (
          <Icon
            name="chevronRight"
            size={20}
            className="shrink-0 self-center text-fg-2"
          />
        )}
      </AppLink>
      {end && <div className="shrink-0 self-center">{end}</div>}
    </div>
  )
}

/** The poster, the title, its facts and why, and the Nota prevista. */
function RowBody({
  title,
  facts,
  reason,
  posterUrl,
  predicted,
}: {
  title: string
  facts?: string
  reason?: string
  posterUrl?: string | null
  predicted?: number | null
}) {
  return (
    <>
      <Poster
        src={posterUrl}
        title={title}
        sizes="56px"
        className="w-14 shrink-0 rounded-sm"
      />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-title-s font-stretch-semi-condensed">
          {title}
        </p>
        {facts && (
          <p className="mt-0.5 truncate text-caption text-fg-2">{facts}</p>
        )}
        {reason && (
          <p className="mt-1 line-clamp-2 text-body-m text-fg-2">{reason}</p>
        )}
      </div>
      {predicted != null && (
        <Stars
          rating={predicted}
          predicted
          className="shrink-0 self-center text-control-s"
        />
      )}
    </>
  )
}

// One line of Evidência (#990): why the app thinks what it thinks of a
// film. The Força is the app's reading, so its three dots are the aisle
// light (The Two Lights Rule), filled one to three, and the screen reader
// hears it in words ("Força forte"). A line that weighs against the film
// says so in words, "pesa contra" after its text (`AgainstMark`, one form
// on every screen, #1348), and its dots and text go grey (#1086): three
// amber dots read as strong in favour, whatever the words said. Its
// source, smaller, under it, named as one ("Fonte: Wikidata"). `EvidenceKey` reads the dots once,
// above the lines (#1034). A film's title in the line is in italics, apart
// from the scores around it (#1088). `StrengthMark` is the same dots alone,
// the one Força mark of the app: the Cartaz's lines and its key, and the
// Declarados and Relatos of a Pessoa's page draw it too (#1216).

export type EvidenceStrength = 'strong' | 'moderate' | 'weak'

/** A Declarado's Força can also be a guess: no dot filled. */
type MarkStrength = EvidenceStrength | 'guess'

const LEVEL: Record<MarkStrength, number> = {
  strong: 3,
  moderate: 2,
  weak: 1,
  guess: 0,
}

const WORD: Record<MarkStrength, string> = {
  strong: 'forte',
  moderate: 'moderada',
  weak: 'fraca',
  guess: 'palpite',
}

/** The Força in three dots, filled one to three (none for a guess), with
 * "Força forte" for the screen reader; `hidden` when a word beside it says
 * the Força already. */
export function StrengthMark({
  strength,
  hidden = false,
  against = false,
}: {
  strength: MarkStrength
  /** The key's: its word beside it says the Força already. */
  hidden?: boolean
  /** Grey, not the aisle light: the Força of a line against the film. */
  against?: boolean
}) {
  const filled = LEVEL[strength]
  return (
    <span
      {...(hidden
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': `Força ${WORD[strength]}` })}
      data-level={filled}
      className="inline-flex gap-1"
    >
      {[1, 2, 3].map((dot) => (
        <span
          key={dot}
          className={cx(
            'size-2 rounded-full border-(length:--border-width-stroke)',
            against ? 'border-fg-2' : 'border-mark-ink',
            dot <= filled && (against ? 'bg-fg-2' : 'bg-mark-ink'),
          )}
        />
      ))}
    </span>
  )
}

/** Where a film's title starts in the engine's wording: after a Nota
 * ("deu 4,5 estrelas a"), a share's base ("deram 4 estrelas ou mais a"), a stated love
 * or hate, the list of high Notas ("nota alta: A", "nota alta, entre eles
 * A", #1348), or the film before it in that list. It ends before its
 * year. */
const FILM_TITLE =
  /(?<=(?:estrelas?|deu [\d,]+|8) (?:ou mais )?a |\bamam? |\bodeiam? |nota alta: |entre eles |\(\d{4}\), |\(\d{4}\) e |parecido com )(.+?)(?= \(\d{4}\))/gu

/** An Evidência line as the screens say it: its Notas in stars (#2966), and
 * each film's title in italics (#1088), since "deu 4 estrelas a 50% (2011)"
 * read "50%" as a score. */
export function EvidenceText({ text }: { text: string }) {
  return <TitlesInItalics text={evidenceInStars(text)} />
}

/** The line as it is written, each film's title in italics. */
export function TitlesInItalics({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const match of text.matchAll(FILM_TITLE)) {
    parts.push(text.slice(at, match.index))
    parts.push(
      <cite key={match.index} className="italic">
        {match[0]}
      </cite>,
    )
    at = match.index + match[0].length
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

/** "pesa contra", the mark of a line against the film (#272): one form,
 * after the text it qualifies, on the Cartaz, the film page and the key
 * (#1348). Lower case, in its outline, never a chip in capitals. */
export function AgainstMark() {
  return (
    <span className="inline-block rounded-full border border-line px-1.5 align-[1px] text-control-s whitespace-nowrap text-fg-2">
      pesa contra
    </span>
  )
}

/** One Evidência under a line that groups an elo (#1535). */
export interface EvidenceDetail {
  readonly text: string
  readonly source: string | null
  readonly strength: EvidenceStrength
}

/** "ver de onde vem" (#1535): under a line that groups the Evidências of
 * one elo ("com Maria Bello, de Gente Grande e Os Suspeitos"), each of
 * them in its own words, with its Força and Fonte. Closed until asked:
 * the line says the reason once. `sourceText` says a Fonte as the screen
 * does. */
/** A Fonte as it is. */
const asItIs = (source: string): string => source

export function EvidenceDetails({
  details,
  sourceText = asItIs,
}: {
  details: ReadonlyArray<EvidenceDetail>
  sourceText?: (source: string) => string | null
}) {
  return (
    <details className="mt-1 font-ui text-caption text-fg-2">
      <summary className="cursor-pointer underline-offset-2 hover:underline">
        ver de onde vem
      </summary>
      <ul className="mt-1 grid gap-1">
        {details.map((detail) => (
          <li
            key={`${detail.text}:${detail.source ?? ''}`}
            className="grid grid-cols-[2rem_1fr] gap-2"
          >
            <span className="flex h-lh items-center">
              <StrengthMark strength={detail.strength} />
            </span>
            <span className="min-w-0 text-pretty">
              <EvidenceText text={detail.text} />
              {detail.source && (
                <span className="block">
                  Fonte: {sourceText(detail.source) ?? detail.source}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function EvidenceLine({
  strength,
  against = false,
  source,
  details,
  sourceText,
  children,
}: {
  strength: EvidenceStrength
  /** It weighs against the film. */
  against?: boolean
  /** Where the Fato came from ("Letterboxd do Bruno"). */
  source?: string | null
  /** The Evidências of the elo the line groups (#1535). */
  details?: ReadonlyArray<EvidenceDetail> | undefined
  /** How a detail's Fonte reads on this screen. */
  sourceText?: (source: string) => string | null
  children: ReactNode
}) {
  return (
    <li
      data-against={against || undefined}
      className={cx(
        'grid grid-cols-[2.25rem_1fr] gap-2 font-ui text-body-m',
        against ? 'text-fg-2' : 'text-fg',
      )}
    >
      <span className="flex h-lh items-center">
        <StrengthMark strength={strength} against={against} />
      </span>
      <span className="min-w-0 text-pretty">
        {typeof children === 'string' ? (
          <EvidenceText text={children} />
        ) : (
          children
        )}
        {against && (
          <>
            {' '}
            <AgainstMark />
          </>
        )}
        {source && (
          <span className="block text-caption text-fg-2">Fonte: {source}</span>
        )}
        {details && details.length > 0 && (
          <EvidenceDetails
            details={details}
            {...(sourceText && { sourceText })}
          />
        )}
      </span>
    </li>
  )
}

/** What the dots say, once, above the lines: "Força ●●● forte ●●○
 * moderada ●○○ fraca". */
export function EvidenceKey() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-caption text-fg-2">
      <span>Força:</span>
      {(['strong', 'moderate', 'weak'] as const).map((strength) => (
        <span key={strength} className="inline-flex items-center gap-1.5">
          <StrengthMark strength={strength} hidden />
          {WORD[strength]}
        </span>
      ))}
    </p>
  )
}
