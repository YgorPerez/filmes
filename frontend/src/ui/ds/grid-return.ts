import { useRouter, type AnyRouter } from '@tanstack/react-router'
import type { VirtualItem } from '@tanstack/react-virtual'
import { useState } from 'react'

// Where she left a long list (#4914), by the page's entry in the history: coming back to it, the grid draws its rows
// once and in their place. Without this it first draws the top of the list, and the rows she was at only after the
// router brings the scroll back.

/** What a grid knew of itself as she left its page. */
export type LeftGrid = {
  readonly offset: number
  /** Where the list starts on the page, and the gap between its rows. */
  readonly top: number
  readonly gap: number
  readonly columns: number
  /** The rows already measured. */
  readonly measured: Array<VirtualItem>
}

/** How many grids are kept, the last ones left. */
const KEPT = 20

const left = new Map<string, LeftGrid>()

/** The entry she leaves and the one she goes to, only while one page takes
 * the other's place. */
function crossing(router: AnyRouter | undefined) {
  const from = router?.stores.resolvedLocation.get()?.state.__TSR_key
  const to = router?.latestLocation.state.__TSR_key
  return from && to && from !== to ? { from, to } : null
}

const nameOf = (entry: string, label: string) => `${entry} ${label}`

/** What the grid `label` was when she left the page she now comes back to, and
 * how to say it for the next time. */
export function useLeftGrid(label: string) {
  // A story, or a test, may have no router: nothing is kept.
  const router: AnyRouter | undefined = useRouter({ warn: false })
  const [was] = useState(() => {
    const pages = crossing(router)
    return pages ? left.get(nameOf(pages.to, label)) : undefined
  })
  const [keep] = useState(() => (read: () => LeftGrid | null) => {
    const pages = crossing(router)
    const grid = pages && read()
    if (!grid) return
    const name = nameOf(pages.from, label)
    left.delete(name)
    left.set(name, grid)
    const [oldest] = left.keys()
    if (left.size > KEPT && oldest !== undefined) left.delete(oldest)
  })
  return { was, keep }
}
