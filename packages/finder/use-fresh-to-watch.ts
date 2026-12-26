import { useEffect } from 'react'
import { toWatchKey, type PageEvent } from './page-cache'

/** Runs `again` when the server has a newer Para ver than the kept one she
 * sees (#3684). */
export function useFreshToWatch(
  listen: ((listener: (event: PageEvent) => void) => () => void) | undefined,
  again: () => void,
) {
  useEffect(
    () =>
      listen?.((event) => {
        if (event.kind === 'fresh' && toWatchKey(event.key)) again()
      }),
    [again, listen],
  )
}
