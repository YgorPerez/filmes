import { useEffect } from 'react'

// Whether the screen shows the Casa's password or its link (#3206):
// "Relatar problema" then sends no picture of it.

const shown = new Set<object>()
export const secretShown = () => shown.size > 0

export function useSecretOnScreen(on: boolean) {
  useEffect(() => {
    if (!on) return
    const secret = {}
    shown.add(secret)
    return () => {
      shown.delete(secret)
    }
  }, [on])
}
