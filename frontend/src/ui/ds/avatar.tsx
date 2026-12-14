// A Presente's colour (DESIGN.md, Avatares; The One Color Per Person Rule):
// one per Pessoa by her slug (`personColors` of the engine, #1224), the same
// on every phone and screen, in her avatar in the legend and in the marks,
// always with her initial or name beside it.
// Hollow (a ring in her colour) is the Presente without a Fato.

/** What a colour needs to know of a Presente. */
interface Person {
  /** Her colour, from 1, by `personColors`. */
  readonly color: number
  readonly initial: string
  readonly name: string
}

// One class list per person colour, written out so Tailwind finds them.
const FILLED = [
  'bg-person-1 border-person-1',
  'bg-person-2 border-person-2',
  'bg-person-3 border-person-3',
  'bg-person-4 border-person-4',
  'bg-person-5 border-person-5',
  'bg-person-6 border-person-6',
]
const HOLLOW = [
  'border-person-1 text-person-1',
  'border-person-2 text-person-2',
  'border-person-3 text-person-3',
  'border-person-4 text-person-4',
  'border-person-5 text-person-5',
  'border-person-6 text-person-6',
]
const colorOf = (person: Person, hollow: boolean) =>
  (hollow ? HOLLOW : FILLED)[(person.color - 1) % FILLED.length]

/** A Presente's initial in her colour, 24px; hollow when she has no Fato.
 * `named`: her name sits beside it, so one letter is enough, never the
 * two that tell Iara from Isa in a row of initials (#1298). */
export function Avatar({
  person,
  hollow = false,
  named = false,
}: {
  person: Person
  hollow?: boolean
  named?: boolean
}) {
  return (
    <span
      className={`inline-flex size-6 shrink-0 items-center justify-center rounded-round border-2 font-display text-avatar ${
        hollow ? 'bg-transparent' : 'text-on-person'
      } ${colorOf(person, hollow)}`}
    >
      {named ? Array.from(person.initial)[0] : person.initial}
    </span>
  )
}
