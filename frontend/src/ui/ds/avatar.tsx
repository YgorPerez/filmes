import { Fragment, useState } from 'react'
import { Icon } from './icons'

// A Presente's colour (DESIGN.md, Avatares; The One Color Per Person Rule): one per Pessoa by her slug
// (`personColors` of the engine, #1224), the same on every phone and screen, in her avatar in the legend and in the
// marks, always with her initial or name beside it. Hollow (a ring in her colour) is the Presente without a Fato.

/** What a colour needs to know of a Presente. */
interface Person {
  /** Her colour, from 1, by `personColors`. */
  readonly color: number
  readonly initial: string
  readonly name: string
  /** The Avatar she chose from the gallery (#1951); without one, or with
   * one the gallery no longer has, her initial. */
  readonly id?: string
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

const SIZES = {
  small: { px: 24, box: 'size-6', text: 'text-avatar' },
  medium: { px: 56, box: 'size-14', text: 'text-title-l' },
  large: { px: 80, box: 'size-20', text: 'text-display' },
} as const

/** A Presente's initial in her colour, 24px; hollow when she has no Fato.
 * `named`: her name sits beside it, so one letter is enough, never the
 * two that tell Iara from Isa in a row of initials (#1298). `medium`: the
 * 56px face beside her name, over Você (#2834). `large`: the
 * 80px face on "Quem está assistindo?", her name under it (#1950). Her
 * chosen Avatar takes the initial's place, ringed in her colour (#1951). */
export function Avatar({
  person,
  hollow = false,
  named = false,
  medium = false,
  large = false,
}: {
  person: Person
  hollow?: boolean
  named?: boolean
  medium?: boolean
  large?: boolean
}) {
  const size = SIZES[large ? 'large' : medium ? 'medium' : 'small']
  // The id's file, without the gallery's list, which stays out of the entry
  // chunk: an id the gallery no longer has is a 404, and her initial shows.
  const [failed, setFailed] = useState(false)
  if (person.id && !failed)
    return (
      <img
        src={`/avatares/${person.id}.svg`}
        alt=""
        onError={() => setFailed(true)}
        // An error before hydration fires no onError: read it on mount.
        ref={(img) => {
          if (img?.complete && !img.naturalWidth) setFailed(true)
        }}
        width={size.px}
        height={size.px}
        className={`shrink-0 rounded-round border-2 object-cover ${size.box} ${colorOf(person, false)}`}
      />
    )
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-round border-2 font-display ${size.box} ${size.text} ${hollow ? 'bg-transparent' : 'text-on-person'} ${colorOf(person, hollow)}`}
    >
      {named || medium || large
        ? Array.from(person.initial)[0]
        : person.initial}
    </span>
  )
}

// A file name that wraps only where it has a separator (#1363): a break after each `_`, `-`, `.` or `/`, so
// "minhas_notas_2024.csv" goes to the next line as "minhas_" and "notas_2024.csv", never "minhas_no" and
// "tas_2024.csv". A word longer than the line, with no separator in it, still breaks, so nothing runs out of the
// card.

const SEPARATED = /(?<=[_\-./])/

/** Each part with where it starts in the text: its key. */
const pieces = (text: string) => {
  let at = 0
  return text.split(SEPARATED).map((part) => {
    const piece = { at, part }
    at += part.length
    return piece
  })
}

export function Breakable({ text }: { text: string }) {
  const parts = pieces(text)
  return (
    <span className="break-words">
      {parts.map(({ at, part }, i) => (
        <Fragment key={at}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </span>
  )
}

// The chevron at the end of a row that leads to another page (DESIGN.md, Prateleira de navegação), the same "›" as
// `LinkList` and `FilmRow`, in `ink-2`; the long arrow made the Pessoas rows the odd ones out (#1366).

export function RowArrow({ className = '' }: { className?: string }) {
  return (
    <Icon
      name="chevronRight"
      size={16}
      className={`shrink-0 text-ink-2 ${className}`}
    />
  )
}
