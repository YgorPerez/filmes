// Where the TV's remote is, for the plays of the screen stories.
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { settles } from './story-press'

const says = (piece: Element) =>
  piece.getAttribute('aria-label') ?? piece.textContent

/** Throws unless the remote is on the button that says `words`. */
export const focused = (words: string) => () => {
  // With no focus the body has it, and it says every word of the page.
  const at = document.activeElement?.closest('[role=button]')
  if (!at || !says(at)?.includes(words))
    throw new Error(`The focus is on ${at && says(at)}`)
}

let mount = (): void => {
  throw new Error('No OnTv around the story')
}

/** A page `starts` mounts again: a browser is no TV until the play says so
 * (`onTv`), so the first time nothing takes the focus. */
export function OnTv({ children }: { children: ReactNode }) {
  const [times, again] = useState(0)
  useEffect(() => {
    mount = () => again((n) => n + 1)
  }, [])
  return <Fragment key={times}>{children}</Fragment>
}

/** Where the remote starts as the page opens: on one piece alone. */
export async function starts(words: string) {
  mount()
  await settles(() => {
    focused(words)()
    const asking = document.querySelectorAll('[data-tv-focus]').length
    if (asking !== 1) throw new Error(`${asking} pieces ask for the focus`)
  })
}
