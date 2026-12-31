/** `ask`, whose first answer is asked for at once, before anyone wants it:
 * the page that needs it is still being made. That answer is for whoever asks
 * first, and from then on each time asks again. */
export function askedAhead<T>(ask: () => Promise<T>): () => Promise<T> {
  let ahead: Promise<T> | undefined = ask()
  // Its failure is told by whoever asks for it, some moments from now.
  ahead.catch(() => undefined)
  return () => {
    const answer = ahead ?? ask()
    ahead = undefined
    return answer
  }
}
