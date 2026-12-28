// The TV's page of a title (#3964) for the plays of its stories: its list, the
// section a line opens, and Back.
import { use, useEffect } from 'react'
import { Platform } from 'react-native'
import type { PageFrame } from './page-frame'
import { onScreen } from './story-fit'
import { settles } from './story-press'
import { tv } from './story-rooms'
import { PageFrameContext } from './use-landing'

let page: PageFrame | null = null

/** The page of the story, which `goBack` asks. */
export function ShownPage() {
  const frame = use(PageFrameContext)
  useEffect(() => {
    page = frame
  }, [frame])
  return null
}

/** A story whose page opens as on a TV, where the app says where the remote
 * starts and lands: a browser's `Platform` is no TV. */
export const remote = {
  ...tv,
  beforeEach: () => {
    const platform = Platform as { isTV?: boolean }
    platform.isTV = true
    return () => {
      delete platform.isTV
    }
  },
}

const nameOf = (piece: Element) => piece.ariaLabel ?? piece.textContent

/** What the remote stops on in the list, from the top down, by the names a
 * screen reader hears. */
export const lines = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-testid="title-list"] [tabindex="0"]',
    ),
  ].filter((piece) => piece.offsetParent)

/** The line whose name starts with `words`. */
export function line(words: string) {
  const found = lines().find((piece) => nameOf(piece).startsWith(words))
  if (!found) throw new Error(`No ${words} in ${lines().map(nameOf).join()}`)
  return found
}

/** The list says these and no other, in this order. */
export const listSays = (names: readonly string[]) =>
  settles(() => {
    const said = lines().map(nameOf)
    if (said.join('\n') !== names.join('\n'))
      throw new Error('The list says ' + said.join(' | '))
  })

/** Down from the first line reaches each of the others: one under another. */
export function vertical() {
  const tops = lines().map((piece) => piece.getBoundingClientRect())
  for (const [at, box] of tops.entries())
    if (at && box.top < tops[at - 1]!.bottom - 7)
      throw new Error(`${nameOf(lines()[at]!)} is beside another`)
}

/** The remote is on the piece whose name starts with `words`. */
export const remoteOn = (words: string) =>
  settles(() => {
    const on = document.activeElement
    if (!on || !nameOf(on).startsWith(words))
      throw new Error(`The remote is on ${on && nameOf(on)}, not on ${words}`)
  })

export function goBack() {
  if (!page?.back()) throw new Error('Back leaves the page')
}

/** The words of the title and the start of its list, with the page at its
 * top. */
export function firstScreen(root: HTMLElement, synopsis: string) {
  const words = [...root.querySelectorAll('[dir="auto"]')]
  const text = (starts: string) => {
    const found = words.find((piece) => piece.textContent.startsWith(starts))
    if (!found) throw new Error('No ' + starts)
    return found
  }
  onScreen([
    root.querySelector('[role="heading"]')!,
    text('IMDb'),
    text('pra você'),
    text(synopsis),
    ...lines().slice(0, 3),
  ])
}

/** Section-only stories use the same list without playback or a trailer. */
export const noPlayback = {
  play: null,
  trailer: { stopped: false, loud: false, stop: undefined, sound: undefined },
}
