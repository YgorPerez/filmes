// The TV's two columns (#3966) for the plays of their stories. A browser has
// no arrows between pieces: `goIn` asks for the focus as Android gives it to
// the right column, and `comesOutTo` reads where Left takes it.
import { OPENING } from './page-shape'
import { settles } from './story-press'

const pieces = (column: 'lines' | 'content') =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-testid="columns-${column}"] [tabindex="0"]`,
    ),
  ].filter((piece) => piece.offsetParent)

const nameOf = (piece: Element) => piece.ariaLabel ?? piece.textContent

/** The line of the left column with that name. */
export function columnLine(name: string) {
  const found = pieces('lines').find((piece) => nameOf(piece) === name)
  if (!found)
    throw new Error(`No ${name} in ${pieces('lines').map(nameOf).join()}`)
  return found
}

/** The left column has these lines and no other. */
export const columnSays = (names: readonly string[]) =>
  settles(() => {
    const said = pieces('lines').map(nameOf)
    if (said.join('\n') !== names.join('\n'))
      throw new Error('The column says ' + said.join(' | '))
  })

/** The remote is on that line of the left column. */
export const remoteOnLine = (name: string) =>
  settles(() => {
    if (document.activeElement !== columnLine(name))
      throw new Error('The remote is not on ' + name)
  })

const content = () => {
  const found = document.querySelector<HTMLElement>(
    '[data-testid="columns-content"]',
  )
  if (!found) throw new Error('No right column')
  return found
}

/** The right column is `name`'s: its line is the one chosen, `words` are
 * there, and Left comes out to that line. */
export const opensBeside = (name: string, words: string) =>
  settles(() => {
    if (!content().textContent.includes(words))
      throw new Error(`No ${words} beside ${name}`)
    const chosen = pieces('lines').filter((piece) => piece.ariaSelected)
    const on = chosen.filter((piece) => piece.ariaSelected === 'true')
    if (on.map(nameOf).join() !== name)
      throw new Error('Chosen: ' + on.map(nameOf).join())
    const guide = columnLine(name).closest<HTMLElement>('[data-goes-to]')
    if (guide?.dataset.goesTo !== columnLine(name).dataset.testid)
      throw new Error('Left goes to ' + guide?.dataset.goesTo)
  })

/** Right, from the line that is open. */
export function goIn() {
  const guide = content() as HTMLElement & { requestTVFocus(): void }
  guide.requestTVFocus()
}

/** Right comes in by the piece with that name; with none, by the one she was
 * on. */
export const comesInTo = (name: string | undefined) =>
  settles(() => {
    const { tvEntry } = content() as HTMLElement & { tvEntry?: HTMLElement }
    const to = tvEntry && nameOf(tvEntry)
    if (to !== name) throw new Error(`Right goes to ${to}, not to ${name}`)
  })

export const remoteInside = () =>
  settles(() => {
    if (!pieces('content').some((piece) => piece === document.activeElement))
      throw new Error('The remote is not in the right column')
  })

/** The right column waits: its shape is there, and nothing to press. */
export const waits = () =>
  settles(() => {
    if (!content().querySelector(`[aria-label="${OPENING}"]`))
      throw new Error('No skeleton')
    if (pieces('content').length) throw new Error('It has pieces already')
  })

export const drawnInside = () => pieces('content').length
