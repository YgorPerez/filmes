import type { ReactNode } from 'react'
import type { BillboardReaction } from '@filmes/engine'
import { sureness } from './ds/nota'
import { Stars } from './ds/stars'

// Each Presente on the film of a told Sessão, as the Cartaz and Última Sessão say it (#1459, #2965): the Nota prevista
// the version stored, in amber, beside her own Nota or her Relato: "Você: previsto ★ 4 · deu ★ 3".

const REACTION = {
  predicted: 'previsto',
  rating: 'deu',
  level: { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' },
} as const

/** The engine writes both Notas as text, 1 to 10: "8,3". */
const ratingOf = (text: string) => Number(text.replace(',', '.'))

export function ReactionLine({
  name,
  reaction,
}: {
  /** "Você" or her name. */
  name: string
  reaction: BillboardReaction
}) {
  const { predicted, rating, reaction: level } = reaction
  const parts: [string, ReactNode][] = []
  if (predicted !== null)
    parts.push([
      'predicted',
      <>
        {REACTION.predicted}{' '}
        <Stars rating={ratingOf(predicted)} predicted who={name} />
      </>,
    ])
  if (rating !== null)
    parts.push([
      'rating',
      <>
        {REACTION.rating} <Stars rating={ratingOf(rating)} />
      </>,
    ])
  if (level !== null) parts.push(['level', REACTION.level[level]])
  return (
    <>
      {name}:{' '}
      {parts.map(([key, part], i) => (
        <span key={key}>
          {i > 0 && ' · '}
          {part}
        </span>
      ))}
    </>
  )
}

/** One Nota prevista on the line: "★ 4 (84%)", in the aisle light. */
export function PredictedStars({
  who,
  value,
  confidence,
}: {
  who: string
  value: number
  confidence?: number
}) {
  return (
    <span className="font-semibold whitespace-nowrap text-mark-ink">
      <Stars rating={value} predicted who={who} confidence={confidence} />
      <span aria-hidden="true">{sureness(confidence)}</span>
    </span>
  )
}

/** Whose Nota prevista it is, then the stars: "Ana ★ 4". */
export function NamedPrediction({
  who,
  value,
}: {
  who: string
  value: number
}) {
  return (
    <>
      {who} <Stars rating={value} predicted who={who} />
    </>
  )
}
