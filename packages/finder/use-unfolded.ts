import { useState } from 'react'

/** What she unfolded in a tab, by name. The page keeps it, not the piece:
 * the rows of a tab may go while another is open (#3471). */
export function useUnfolded() {
  const [names, set] = useState<readonly string[]>([])
  const open = (name: string) => set((now) => [...now, name])
  return {
    has: (name: string) => names.includes(name),
    open,
    turn: (name: string) =>
      names.includes(name)
        ? set((now) => now.filter((other) => other !== name))
        : open(name),
  }
}

export type Unfolded = ReturnType<typeof useUnfolded>
