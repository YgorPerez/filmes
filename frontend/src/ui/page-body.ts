import { useSyncExternalStore } from 'react'

// The page's body, for a layer portalled out of a form (the film's sheet,
// Indicar): null on the server and in the first render, the body once
// hydrated, so no render reads `document` before the browser has one.

const never = () => () => {}

/** `document.body` in the browser; null while rendering on the server. */
export function usePageBody(): HTMLElement | null {
  return useSyncExternalStore(
    never,
    () => document.body,
    () => null,
  )
}
