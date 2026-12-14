import type {
  BillboardLine,
  BillboardPerson,
  BillboardPrediction,
} from '@filmes/engine'
import { lineLink, type LineLink } from '@filmes/engine/line-link'
import { useId, type ReactNode } from 'react'
import { BILLBOARD } from './billboard-lines'
import { InlineIcon } from './ds/icons'
import {
  AgainstMark,
  EvidenceDetails,
  EvidenceText,
  StrengthMark,
} from './ds/evidence-line'
import { Hint } from './ds/hint'
import { noteWithConfidence } from './ds/nota'
import { ExplainedPredicted } from './prediction-breakdown'
import { usePredictionBreakdownLoader } from './prediction-breakdown-loader'
import { sessionSourceText } from './source-text'

// The pieces of "Por que" that the Cartaz card and the film's sheet both
// show: one line of Evidência and the Nota prevista line. Their own module,
// so the card and the sheet do not import each other.

/** Their names as the Cartaz says them: the Dono who looks is "Você"
 * (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** One line of "Por que": the Força, then whose it is and the engine's
 * text, with the Fonte below. A line against the film (a Já visto) says
 * "pesa contra" after it, never read as a reason to like it (#272). */
export function BillboardEvidence({
  line,
  people,
}: {
  line: BillboardLine
  people: ReadonlyMap<string, BillboardPerson>
}) {
  const who = line.people.flatMap((slug) => people.get(slug) ?? [])
  return (
    <li className="grid grid-cols-[28px_1fr] gap-xs text-body-m">
      <span className="flex h-lh items-center">
        <StrengthMark strength={line.strength} against={line.against} />
      </span>
      <span>
        {who.length > 0 && (
          <>
            <span className="font-semibold">{namesOf(who)}:</span>{' '}
          </>
        )}
        <EvidenceText text={line.text} />
        {line.against && (
          <>
            {' '}
            <AgainstMark />
          </>
        )}
        {line.source && (
          <span className="block text-caption text-fg-2">
            {sessionSourceText(line.source)}
          </span>
        )}
        {line.details && line.details.length > 0 && (
          <EvidenceDetails
            details={line.details}
            sourceText={sessionSourceText}
          />
        )}
      </span>
    </li>
  )
}

/** Each Presente's Nota prevista, in the people's order, under the title
 * of "Por que": "previsto · Ana 8,3 (84%) · Iara 7,1 (60%)", the numbers
 * in the aisle light's ink, each with how sure it is when the version kept
 * its spread (#1702). Her name carries the hint of how many taste neighbours back
 * it, when the version kept it; where the page gives a loader (#651), it
 * opens "Como chegamos nisso" instead, unless `explain` is off (the
 * Cartaz card, #1644). A Presente with no Nota prevista is
 * left out of the line (#263), and with nobody to name there is no line
 * (#1349): "ninguém de gosto parecido viu ainda" on every card said
 * nothing. */
export function Predicted({
  ratings,
  people,
  film,
  explain = true,
}: {
  ratings: readonly BillboardPrediction[]
  people: readonly BillboardPerson[]
  /** The film's id, for the breakdown. */
  film?: string
  /** The names open "Como chegamos nisso" where the page gives a loader;
   * the Cartaz card's line is plain, its sheet explains (#1644). */
  explain?: boolean
}) {
  const { card } = BILLBOARD
  const load = usePredictionBreakdownLoader()
  const predicted = new Map(ratings.map((p) => [p.person, p]))
  const shown = people.flatMap((person) => {
    const rating = predicted.get(person.slug)
    return rating ? [{ person, rating }] : []
  })
  if (shown.length === 0) return null
  if (explain && load !== null && film !== undefined)
    return (
      <ExplainedPredicted
        title={card.predicted}
        entries={shown.map(({ person, rating }) => ({
          slug: person.slug,
          label: person.label,
          text: rating.text,
          ...(rating.confidence !== undefined && {
            confidence: rating.confidence,
          }),
        }))}
        film={film}
        load={load}
      />
    )
  return (
    <p className="text-caption text-fg-2 tabular-nums">
      {card.predicted}
      {shown.map(({ person, rating }) => {
        const hint =
          rating.raters === undefined ? null : card.predictedHint(rating.raters)
        return (
          <span key={person.slug}>
            {' · '}
            {hint === null ? (
              person.label
            ) : (
              <Hint label={card.predictedLabel(person.label, hint)} hint={hint}>
                {person.label}
              </Hint>
            )}{' '}
            <span className="font-semibold text-mark-ink">
              {noteWithConfidence(rating.text, rating.confidence)}
            </span>
          </span>
        )
      })}
    </p>
  )
}

/** How many lines through no elo show before their fold. */
const LOOSE_SHOWN = 3
/** How many lines of an elo show before its fold. */
const ELO_SHOWN = 2

type EloLine = {
  readonly text: string
  readonly details?: ReadonlyArray<{ readonly text: string }>
}

/** The lines through no elo first, in their order, then one group per
 * elo, in the order of its strongest line (#1591). */
function byElo<L extends EloLine>(lines: readonly L[]) {
  const loose: L[] = []
  const groups = new Map<LineLink, L[]>()
  for (const line of lines) {
    const link = lineLink(line)
    if (link === null) loose.push(line)
    else groups.set(link, [...(groups.get(link) ?? []), line])
  }
  return { loose, groups: [...groups] }
}

/** A fold of lines past the first ones: "Mais 2 em elenco". */
function MoreLines({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <details className="group/more flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-sm text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 text-fg-2 transition-[rotate] group-open/more:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <ul aria-label={label} className="mt-xs flex flex-col gap-2.25">
        {children}
      </ul>
    </details>
  )
}

/** A film's lines grouped by elo (#1591): the lines through no elo (the
 * neighbours, a Declarado, a Já visto) first, the strongest few with the
 * rest folded, then one group per elo, "Elenco · 2", each folding past its
 * first two. `render` draws a line as an `<li>`; `after` goes last in the
 * loose list (who has no Fato). */
export function EloGroups<L extends EloLine>({
  lines,
  label,
  render,
  after,
}: {
  lines: readonly L[]
  /** The list's name for a screen reader. */
  label: string
  render: (line: L) => ReactNode
  after?: ReactNode
}) {
  const { loose, groups } = byElo(lines)
  const base = useId()
  return (
    <div className="flex flex-col gap-md">
      {(loose.length > 0 || after) && (
        <div className="flex flex-col">
          <ul aria-label={label} className="flex flex-col gap-2.25">
            {loose.slice(0, LOOSE_SHOWN).map(render)}
            {after}
          </ul>
          {loose.length > LOOSE_SHOWN && (
            <MoreLines label={BILLBOARD.more(loose.length - LOOSE_SHOWN)}>
              {loose.slice(LOOSE_SHOWN).map(render)}
            </MoreLines>
          )}
        </div>
      )}
      {groups.map(([link, its]) => {
        const name = BILLBOARD.elo[link]
        const id = `${base}-${link}`
        return (
          <div key={link} className="flex flex-col gap-xs">
            <p id={id} className="text-control-s font-semibold text-fg-2">
              {BILLBOARD.eloCount(name, its.length)}
            </p>
            <ul aria-labelledby={id} className="flex flex-col gap-2.25">
              {its.slice(0, ELO_SHOWN).map(render)}
            </ul>
            {its.length > ELO_SHOWN && (
              <MoreLines
                label={BILLBOARD.eloMore(its.length - ELO_SHOWN, name)}
              >
                {its.slice(ELO_SHOWN).map(render)}
              </MoreLines>
            )}
          </div>
        )
      })}
    </div>
  )
}
