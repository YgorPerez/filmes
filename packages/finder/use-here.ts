import { useEffect, useRef } from 'react'

/** Whether the piece is still on the screen, for an answer that comes back
 * after she left it. */
export function useHere() {
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  return here
}
