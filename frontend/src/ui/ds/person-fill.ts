// Each Pessoa's colour, written out so Tailwind finds them (DESIGN.md, As cores das Pessoas).
const FILLS = [
  'bg-person-1 border-person-1',
  'bg-person-2 border-person-2',
  'bg-person-3 border-person-3',
  'bg-person-4 border-person-4',
  'bg-person-5 border-person-5',
  'bg-person-6 border-person-6',
]

/** The fill of colour `color`, from 1, by `personColors`. */
export const personFill = (color: number) => FILLS[(color - 1) % FILLS.length]
