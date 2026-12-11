import type {
  BillboardLine,
  BillboardPerson,
  BillboardPrediction,
} from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import {
  AgainstMark,
  EvidenceDetails,
  EvidenceText,
  StrengthMark,
} from './ds/evidence-line'
import { Hint } from './kit/hint'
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
 * of "Por que": "previsto · Ana 8,3 · Iara 7,1", the numbers in the aisle
 * light's ink. Her name carries the hint of how many taste neighbours back
 * it, when the version kept it; where the page gives a loader (#651), it
 * opens "Como chegamos nisso" instead. A Presente with no Nota prevista is
 * left out of the line (#263), and with nobody to name there is no line
 * (#1349): "ninguém de gosto parecido viu ainda" on every card said
 * nothing. */
export function Predicted({
  ratings,
  people,
  film,
  invite = true,
}: {
  ratings: readonly BillboardPrediction[]
  people: readonly BillboardPerson[]
  /** The film's id, for the breakdown. */
  film?: string
  /** Says "Toque no nome.": on the Cartaz, its first card only (#1405). */
  invite?: boolean
}) {
  const { card } = BILLBOARD
  const load = usePredictionBreakdownLoader()
  const predicted = new Map(ratings.map((p) => [p.person, p]))
  const shown = people.flatMap((person) => {
    const rating = predicted.get(person.slug)
    return rating ? [{ person, rating }] : []
  })
  if (shown.length === 0) return null
  if (load !== null && film !== undefined)
    return (
      <ExplainedPredicted
        title={card.predicted}
        entries={shown.map(({ person, rating }) => ({
          slug: person.slug,
          label: person.label,
          text: rating.text,
        }))}
        film={film}
        load={load}
        invite={invite}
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
            <span className="font-semibold text-mark-ink">{rating.text}</span>
          </span>
        )
      })}
    </p>
  )
}
