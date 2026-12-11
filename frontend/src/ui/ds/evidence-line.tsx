import type { ReactNode } from 'react'
import { cx } from './cx'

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
