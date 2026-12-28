// How "Toda a equipe" (#4525) sets its people: in each department, the
// portraits first and whoever has no photo in a compact list after them. The
// site lays them out in CSS; the app's list draws a line at a time, and each
// one's height is known before it is drawn: a chip leads straight to its
// department, and only the photos near the screen are asked for.
import { departments, type CrewPerson, type CrewSection } from './full-crew.ts'
import { PORTRAIT_RATIO } from './portrait.ts'
import { theme } from './theme.ts'

/** How many stand on a line, and the room of each one's words, in dp. */
export type CrewGrid = {
  readonly fontScale: number
  readonly room: number
  readonly faces: number
  readonly face: number
  readonly names: number
  readonly name: number
}

/** The focus ring of a card and the room inside it, on its two sides. */
const RING = 12
/** Between two people, side by side. */
export const GAP = 4

export function crewGrid({
  room,
  fontScale,
  television,
}: {
  /** The width of the list. */
  room: number
  fontScale: number
  television: boolean
}): CrewGrid {
  const fit = (least: number) =>
    Math.max(1, Math.floor((room + GAP) / (least + GAP)))
  const words = (count: number) =>
    Math.floor((room - (count - 1) * GAP) / count) - RING
  // A large font needs a wider portrait for its words.
  const faces = fit(television ? 116 : fontScale < 1.3 ? 106 : 150)
  const names = fit(fontScale < 1.3 ? 240 : 320)
  return {
    fontScale,
    room,
    faces,
    face: words(faces),
    names,
    name: words(names),
  }
}

export type CrewLine = {
  readonly kind: 'title' | 'faces' | 'names'
  /** Its department: its place among them, and its name. */
  readonly at: number
  readonly title: string
  readonly people: readonly CrewPerson[]
  /** Of each one's card, its focus ring and all. */
  readonly width: number
  /** Where it starts in the list, and how tall it is, in dp. */
  readonly top: number
  readonly height: number
}

const NARROW = /[\sfijlrtI.,;:'’()|/-]/
const WIDE = /[mwMWÆŒ@%&—]/
/** How wide a letter of the app's font is, in ems, with some to spare. */
function widthOf(letter: string) {
  if (letter.codePointAt(0)! >= 0x1100) return 1
  if (NARROW.test(letter)) return 0.34
  if (WIDE.test(letter)) return 0.9
  return letter === letter.toLowerCase() ? 0.56 : 0.68
}

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0)

/** How many lines `words` take in `width`, at a font size. */
export function linesOf(words: string, width: number, size: number) {
  let lines = 1
  let used = 0
  for (const word of words.trim().split(/\s+/)) {
    const long = sum(Array.from(word, widthOf)) * size
    const after = used && used + widthOf(' ') * size
    if (after + long <= width) {
      used = after + long
      continue
    }
    if (used) lines++
    // One longer than the line goes on in the next ones.
    const more = Math.max(0, Math.ceil(long / width) - 1)
    lines += more
    used = long - more * width
  }
  return lines
}

type Look = 'titleS' | 'bodyM' | 'controlS' | 'caption'

function textHeight(
  look: Look,
  words: string,
  width: number,
  fontScale: number,
) {
  const { fontSize, lineHeight } = theme.text[look]
  return (
    linesOf(words, width, fontSize * fontScale) *
    Math.ceil(lineHeight * fontScale)
  )
}

/** What stands around the words of each kind of line: the ring, the space
 * between the parts and the space under it. */
const AROUND = { title: 24, faces: RING + 6 + 8, names: RING + 8 }

/** The least a finger or the remote reaches. */
const LEAST = 56

function heightOf(
  { kind, title, people }: Pick<CrewLine, 'kind' | 'title' | 'people'>,
  { fontScale, room, face, name }: CrewGrid,
) {
  if (kind === 'title')
    return AROUND.title + textHeight('titleS', title, room, fontScale)
  const [width, look] =
    kind === 'faces'
      ? ([face, 'controlS'] as const)
      : ([name, 'bodyM'] as const)
  const words = Math.max(
    ...people.map(
      (person) =>
        textHeight(look, person.name, width, fontScale) +
        textHeight('caption', person.jobs, width, fontScale),
    ),
  )
  return kind === 'faces'
    ? AROUND.faces + Math.ceil(face / PORTRAIT_RATIO) + words
    : Math.max(LEAST, AROUND.names + words)
}

const chunks = <T>(list: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, n) =>
    list.slice(n * size, (n + 1) * size),
  )

/** The whole crew, a line at a time. */
export function crewLines(
  sections: readonly CrewSection[],
  grid: CrewGrid,
): readonly CrewLine[] {
  let top = 0
  return departments(sections).flatMap(({ title, faces, names }, at) =>
    [
      { kind: 'title' as const, people: [] },
      ...chunks(faces, grid.faces).map((people) => ({
        kind: 'faces' as const,
        people,
      })),
      ...chunks(names, grid.names).map((people) => ({
        kind: 'names' as const,
        people,
      })),
    ].map((line) => {
      const height = heightOf({ ...line, title }, grid)
      const width = (line.kind === 'faces' ? grid.face : grid.name) + RING
      const placed = { ...line, title, at, width, top, height }
      top += height
      return placed
    }),
  )
}

/** The department she is at, `top` down a list that shows `view` of it. */
export function departmentAt(
  lines: readonly CrewLine[],
  top: number,
  view: number,
) {
  const last = lines.at(-1)
  if (!last) return 0
  // The last ones may be too short to reach the top.
  if (top > 0 && top + view >= last.top + last.height - 1) return last.at
  return lines[lineAt(lines, top)]!.at
}

/** The line `top` falls in. */
export const lineAt = (lines: readonly CrewLine[], top: number) =>
  Math.max(0, lines.filter((line) => line.top <= top + 1).length - 1)

/** The line of someone, by her page's id. */
export function lineOf(lines: readonly CrewLine[], id: string) {
  const at = lines.findIndex(({ people }) =>
    people.some((person) => person.id === id),
  )
  return at < 0 ? undefined : at
}
