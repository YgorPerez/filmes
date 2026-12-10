import type { ReactNode } from 'react'
import { Segmented } from './ds/segmented'
import { SEEN_AND_RATING } from './seen-and-rating.copy'

// "Já vi?" and "Classificação" (#1294): one block in the Galeria's Filtros
// and in Ajustar, in the same place and the same order, so the two sheets
// ask them alike. Each screen gives its own choice of what was seen (the
// Galeria's is hers, a Sessão's is everyone's) and its own rating field
// (the Galeria's "Classificação até", a Sessão's child), or, where the
// rating lives elsewhere, the line that says where.

export type SeenChoice<V extends string> = {
  readonly label: string
  readonly options: readonly { value: V; label: string }[]
  readonly value: V
  readonly onChange: (value: V) => void
  /** The form field, when the choice goes in a form. */
  readonly name?: string
}

export function SeenAndRating<V extends string>({
  seen,
  rating,
}: {
  /** None where the screen has no Pessoa to see (the rating mode). */
  seen?: SeenChoice<V>
  /** The rating field, or a line that says where it is. */
  rating: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={SEEN_AND_RATING.label}
      className="flex flex-col gap-3"
    >
      {seen && (
        <Segmented
          label={seen.label}
          showLabel
          name={seen.name}
          options={seen.options}
          value={seen.value}
          onChange={seen.onChange}
        />
      )}
      {rating}
    </div>
  )
}

/** The rating's line where the rating is another control's. */
export const RatingElsewhere = ({ children }: { children: ReactNode }) => (
  <div className="font-ui text-fg">
    <p className="mb-1 text-control-s">{SEEN_AND_RATING.rating}</p>
    <p className="text-caption text-fg-2">{children}</p>
  </div>
)
