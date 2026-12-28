import type { Translated } from './use-translation'

// What an Episódio's card keeps between draws (#3471): whether its synopsis is
// cut, and the picture that did not come. It goes by the Episódio, on the page
// and not in the card, because a list gives the views of a card that left the
// screen to another one, and draws the first anew when it comes back.

export type KeptCard = {
  readonly expanded?: boolean
  /** Two lines leave some of its synopsis out. */
  readonly cut?: boolean
  /** The still that failed, by its address: another one is tried. */
  readonly failed?: string
  /** Its synopsis in Portuguese (#4419). */
  readonly translation?: Translated<string>
}

const NOTHING: KeptCard = {}

export function keptCards() {
  const cards = new Map<string, KeptCard>()
  const watchers = new Set<() => void>()
  return {
    /** The same object until something in it changes. */
    of: (episode: string) => cards.get(episode) ?? NOTHING,
    keep: (episode: string, change: KeptCard) => {
      const now = cards.get(episode) ?? NOTHING
      const next = { ...now, ...change }
      if (
        next.expanded === now.expanded &&
        next.cut === now.cut &&
        next.failed === now.failed &&
        next.translation === now.translation
      )
        return
      cards.set(episode, next)
      for (const watcher of watchers) watcher()
    },
    /** Calls `watcher` at each change, until the cleanup. */
    watch: (watcher: () => void) => {
      watchers.add(watcher)
      return () => {
        watchers.delete(watcher)
      }
    },
  }
}

export type KeptCards = ReturnType<typeof keptCards>

/** How many lines of its synopsis a card shows. */
export const SYNOPSIS_LINES = 2

/** Whether the lines a synopsis was laid out in leave some of it out. They
 * come from the text she sees, held to `SYNOPSIS_LINES`: Android then tells no
 * more lines than those, and the last one ends in the ellipsis. */
export const cutShort = (
  lines: readonly { readonly text: string }[],
  synopsis: string,
) =>
  lines.length > SYNOPSIS_LINES ||
  lines.map((line) => line.text).join('') !== synopsis
