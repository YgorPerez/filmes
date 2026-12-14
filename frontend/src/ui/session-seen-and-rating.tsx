import { controlValues } from '#/content/form-fields'
import { useState } from 'react'
import {
  MAX_CHILD_AGE,
  UNSEEN_SHOWN,
  type SessionRequestForm,
} from '#/content/session-request'
import type { ChildPerson } from './youngest-present'
import { ChildSelect } from './present-child'
import { RatingElsewhere, SeenAndRating } from './seen-and-rating'
import { SESSIONS } from './sessions.copy'

// The Sessão's "Já vi?" and "Classificação" (#1294), the Galeria's block
// in Ajustar's Filtros: "Só filmes que ninguém viu" as a choice of two
// (`sem-ja-visto`, with the field that says the form showed it, #996),
// and the child's rating, or, in Nova Sessão, where the Programa's chips
// and the "por causa de" box hold the age (#1276), the line that says so,
// only with a child marked (#1424).

const CHILD_OPTIONS = [
  { value: '', label: SESSIONS.form.childNone },
  { value: '0', label: SESSIONS.form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: SESSIONS.form.childAge(i + 1),
  })),
]

const UNSEEN_OPTIONS = [
  { value: 'sim', label: SESSIONS.form.unseenOnly },
  { value: '', label: SESSIONS.form.unseenToo },
] as const

export function SessionSeenAndRating({
  asked,
  child,
  withChild = true,
  seen = true,
}: {
  asked: Partial<SessionRequestForm>
  /** The child's rating is here (Editar o pedido), with the Pessoas the
   * form offers and the Presentes it starts with, for the "por causa de"
   * box (#1212); none, it is Nova Sessão's other controls'. */
  child?: {
    readonly people: readonly ChildPerson[]
    readonly attendees: readonly string[]
  }
  /** Nova Sessão: whether a child is among the Presentes marked; with
   * none, its line about the child's rating is left out (#1424). */
  withChild?: boolean
  /** Whether "Já viram?" is here: Editar o pedido asks it in the Limites
   * step (#1505), and keeps only the child's rating in Ajustar. */
  seen?: boolean
}) {
  const [unseen, setUnseen] = useState<'' | 'sim'>(
    asked.unseen === false ? '' : 'sim',
  )
  const { form } = SESSIONS
  return (
    <div
      className="contents"
      ref={seen ? controlValues({ [UNSEEN_SHOWN]: 'sim' }) : undefined}
    >
      <SeenAndRating
        seen={
          seen
            ? {
                label: form.seenLabel,
                name: 'sem-ja-visto',
                options: UNSEEN_OPTIONS,
                value: unseen,
                onChange: setUnseen,
              }
            : undefined
        }
        rating={
          child ? (
            <ChildSelect
              people={child.people}
              selected={child.attendees}
              options={CHILD_OPTIONS}
              defaultValue={
                asked.child === undefined || asked.child === false
                  ? ''
                  : String(asked.child)
              }
            />
          ) : withChild ? (
            <RatingElsewhere>{form.ratingByChild}</RatingElsewhere>
          ) : null
        }
      />
    </div>
  )
}
