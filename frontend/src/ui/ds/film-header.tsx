import { AppLink } from './button'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { Poster } from './poster'
import { formatConfidence, formatNota } from './nota'
import { Skeleton, SkeletonText } from './skeleton'
import { Icon } from './icons'

// The head of a film's page (#986), the screen the owner found "horrible" on the phone: one column at 390px with
// nothing side by side that does not fit. The poster beside the title block, the title condensed and large, the
// original title when it differs, a line of facts, then the two Notas as plain numbers with their source (the IMDb's
// and the one the app predicts for whoever looks, "previsto", in amber with no star, #1422). Under it, the actions in
// one row: one primary, the rest secondary. Then the synopsis, which reads at body size.
//
// With a backdrop (#990), the still runs edge to edge behind the top and fades into the room: the one tone transition
// DESIGN.md allows (The No Shadow Rule). The poster and the title sit on its faded foot, so the title always reads on
// the room's own tone. The header bleeds past its parent's 16px gutter (`bleed`) for that. Its sizes follow its own
// box (a container query), so the desktop's side sheet keeps the phone's.

type FilmHeaderFilm = {
  title: string
  originalTitle?: string | null
  /** "1994 · 2h 22 · Drama" */
  facts: string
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
  synopsis?: string | null
  /** The synopsis' language when it is not Portuguese. */
  synopsisLang?: string
}

function Score({
  value,
  label,
  mark = false,
  href,
  srLabel,
}: {
  value: number
  label: string
  mark?: boolean
  href?: string | null
  /** What a screen reader hears after the number. */
  srLabel?: string
}) {
  const body = (
    <>
      <span
        className={
          mark
            ? 'text-title-m text-mark-ink tabular-nums'
            : 'text-title-m tabular-nums'
        }
      >
        {formatNota(value)}
        {srLabel && <span className="sr-only"> {srLabel}</span>}
      </span>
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

/** The still behind the head, fading into the room. */
function Backdrop({ src }: { src: string }) {
  return (
    <div
      aria-hidden="true"
      data-testid="film-backdrop"
      className="absolute inset-x-0 top-0 -z-10 aspect-video max-h-80 overflow-hidden"
      style={{
        maskImage:
          'linear-gradient(to bottom, var(--color-fg) 25%, transparent 72%)',
        WebkitMaskImage:
          'linear-gradient(to bottom, var(--color-fg) 25%, transparent 72%)',
      }}
    >
      <img
        src={src}
        alt=""
        decoding="async"
        fetchPriority="high"
        className="size-full object-cover opacity-80"
      />
    </div>
  )
}

/** IMDb's note and the Nota prevista, when there is either. */
function Scores({ film }: { film: FilmHeaderFilm }) {
  if (film.imdb == null && film.predicted == null) return null
  return (
    <div className="flex gap-5 pt-3">
      {film.imdb != null && (
        <Score
          value={film.imdb}
          label={film.imdbVotes ? `IMDb · ${film.imdbVotes}` : 'IMDb'}
          href={film.imdbHref}
        />
      )}
      {film.predicted != null && (
        <Score
          value={film.predicted}
          label={
            film.predictedConfidence == null
              ? 'previsto'
              : `previsto · ${formatConfidence(film.predictedConfidence)}`
          }
          srLabel={
            film.predictedConfidence == null
              ? 'previsto para você'
              : `previsto para você, ${formatConfidence(film.predictedConfidence)} de confiança`
          }
          mark
        />
      )}
    </div>
  )
}

type FilmHeaderProps = {
  film: FilmHeaderFilm
  /** The row of actions: one primary, the rest secondary. */
  actions?: ReactNode
  /** The age rating's seal, beside the facts. */
  badge?: ReactNode
  /** The title's heading: `h1` on a page, `h2` inside a sheet. */
  as?: 'h1' | 'h2'
  /** Run the backdrop past the parent's 16px gutter. */
  bleed?: boolean
  className?: string
}

export function FilmHeader({
  film,
  actions,
  badge,
  as: Heading = 'h1',
  bleed = false,
  className,
}: FilmHeaderProps) {
  const backdrop = film.backdropUrl ?? null
  return (
    <header
      className={cx(
        '@container relative isolate font-ui text-fg',
        bleed && '-mx-4 px-4',
        backdrop !== null && 'pt-28 @min-[35rem]:pt-44',
        className,
      )}
    >
      {backdrop !== null && <Backdrop src={backdrop} />}
      <div className="flex gap-4">
        <Poster
          src={film.posterUrl}
          title={film.title}
          sizes="(min-width: 900px) 180px, 120px"
          priority
          className="w-30 shrink-0 self-end border border-line @min-[40rem]:w-45"
        />
        <div className="flex min-w-0 flex-1 flex-col justify-end">
          <Heading className="text-display text-balance break-words font-stretch-condensed @min-[40rem]:text-display-wide">
            {film.title}
          </Heading>
          {film.originalTitle && (
            <p className="mt-1 text-caption text-fg-2">{film.originalTitle}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-caption text-fg-2 tabular-nums">
            <span>{film.facts}</span>
            {badge}
          </p>
          <Scores film={film} />
        </div>
      </div>
      {actions && <div className="mt-4 flex gap-2 *:flex-1">{actions}</div>}
      {film.synopsis && (
        <p
          lang={film.synopsisLang}
          className="mt-4 max-w-[65ch] text-body-l text-pretty text-fg"
        >
          {film.synopsis}
        </p>
      )}
    </header>
  )
}

export function FilmHeaderSkeleton() {
  return (
    <div aria-hidden="true" className="@container">
      <div className="flex gap-4">
        <Skeleton className="aspect-[2/3] w-30 shrink-0 rounded-md @min-[40rem]:w-45" />
        <div className="flex flex-1 flex-col justify-end">
          <SkeletonText width="90%" className="text-display" />
          <SkeletonText width="60%" className="text-display" />
          <SkeletonText width="70%" className="mt-2 text-caption" />
          <div className="mt-3 flex gap-5">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-md" />
        <Skeleton className="h-11 flex-1 rounded-md" />
      </div>
      <SkeletonText width="100%" className="mt-4 text-body-l" />
      <SkeletonText width="95%" className="text-body-l" />
      <SkeletonText width="60%" className="text-body-l" />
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
        <span className="inline-flex shrink-0 items-center gap-0.5 self-center text-control-s text-mark-ink tabular-nums">
          <Icon name="star" size={14} filled />
          {formatNota(predicted)}
          <span className="sr-only"> previsto para você</span>
        </span>
      )}
    </>
  )
}

export function FilmRowSkeleton({ reason = false }: { reason?: boolean }) {
  return (
    <div aria-hidden="true" className={cx('flex items-start gap-3 py-2.5')}>
      <Skeleton className="aspect-[2/3] w-14 shrink-0 rounded-sm" />
      <div className="flex-1">
        <SkeletonText width="70%" className="text-title-s" />
        <SkeletonText width="45%" className="text-caption" />
        {reason && <SkeletonText width="90%" className="mt-1 text-body-m" />}
      </div>
    </div>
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
 * ("deu 9 de 10 a"), a share's base ("deram 8 ou mais a"), a stated love
 * or hate, the list of high Notas ("nota alta: A", "nota alta, entre eles
 * A", #1348), or the film before it in that list. It ends before its
 * year. */
const FILM_TITLE =
  /(?<=\d a |ou mais a |\bamam? |\bodeiam? |nota alta: |entre eles |\(\d{4}\), |\(\d{4}\) e |parecido com )(.+?)(?= \(\d{4}\))/gu

/** An Evidência line's text with each film's title in italics (#1088):
 * "deu 8,5 de 10 a 50% (2011)" read "50%" as a score. */
export function EvidenceText({ text }: { text: string }) {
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
