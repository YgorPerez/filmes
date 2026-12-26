// Writes that show at once (#3789): the screen says what she picked before the
// server answers, and goes back when it does not take it. Each title has its
// own line, sent one at a time in the order she asked.

type Line<S> = {
  /** What the server last confirmed. */
  sure: S
  /** The newest write, the only one whose end the screen shows. */
  last: number
  tail: Promise<unknown>
}

export type Written<S> = {
  saved: boolean
  /** A newer write of the same title already speaks for it. */
  passed: boolean
  /** What the server has, as far as the app knows. */
  sure: S
}

/** `show` draws a title's state: the one she picked, then the server's. */
export function optimisticWrites<S>(show: (key: string, state: S) => void) {
  const lines = new Map<string, Line<S>>()
  /** `now` is what the screen says before it, and `next` what it says while
   * the write is on its way (nothing, to wait for the answer). */
  return async function write(
    key: string,
    now: S,
    next: S | undefined,
    send: () => Promise<S>,
  ): Promise<Written<S>> {
    const line = lines.get(key) ?? {
      sure: now,
      last: 0,
      tail: Promise.resolve(),
    }
    lines.set(key, line)
    const turn = ++line.last
    if (next !== undefined) show(key, next)
    const sent = line.tail.then(send).then(
      (state) => {
        line.sure = state
        return true
      },
      () => false,
    )
    line.tail = sent
    const saved = await sent
    const passed = turn !== line.last
    if (!passed) {
      lines.delete(key)
      show(key, line.sure)
    }
    return { saved, passed, sure: line.sure }
  }
}
