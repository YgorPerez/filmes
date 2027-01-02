// The files that took their share of the time of a request (`stalled-file.ts`), and
// go on beside the next one: the first that opens plays. When every link takes
// longer than half of the time, a file that was cut there would never open, and
// neither would the next (#4669).

/** One of them: what opens it, and what lets go of it. */
type Late<F, A> = { file: F; opens: Promise<A>; stop: () => void }

/** `most` is how many go on at once: the oldest lets go for a new one. */
export function lateFiles<F, A>(most = Infinity) {
  const going = new Set<Late<F, A>>()
  const over = new AbortController()
  const opened = Promise.withResolvers<A>()
  let first: A | undefined
  let winner: F | undefined
  /** A language preference waits for completion. A quality preference
   * supplies an absolute deadline, unchanged by another file settling. */
  async function rest(matter: (file: F) => boolean | number) {
    for (;;) {
      let until = Infinity
      const left = [...going].filter(({ file }) => {
        const wait = matter(file)
        if (typeof wait === 'boolean') return wait
        if (wait <= Date.now()) return false
        until = Math.min(until, wait)
        return true
      })
      if (first !== undefined || !left.length) return first
      // A rejection was already recorded as a stall. Only completion matters here.
      const pending: Promise<unknown>[] = left.map(({ opens }) =>
        opens.catch(() => {}),
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      if (Number.isFinite(until))
        pending.push(
          new Promise<void>((done) => {
            timer = setTimeout(done, Math.max(0, until - Date.now()))
          }),
        )
      try {
        await Promise.race(pending)
      } finally {
        clearTimeout(timer)
      }
    }
  }
  function stop() {
    over.abort()
    for (const late of going) late.stop()
  }
  return {
    /** Ends what goes on once the request has its answer. */
    over: over.signal,
    pending: () => going.size > 0,
    count: () => going.size,
    has: (matter: (file: F) => boolean) =>
      [...going].some(({ file }) => matter(file)),
    /** The first that opened, whichever list it came from. */
    first: () => winner,
    /** Resolves once another of them opened or did not, or none when none goes on. */
    next: () =>
      going.size
        ? Promise.race(
            [...going].map(({ opens }) =>
              opens.then(
                () => undefined,
                () => undefined,
              ),
            ),
          )
        : undefined,
    isHere: () => first !== undefined,
    stop,
    /** `opens` goes on. One that fails says no more than that it was slow. */
    keep(late: Late<F, A>) {
      going.add(late)
      const [oldest] = going
      if (going.size > most && oldest) {
        going.delete(oldest)
        oldest.stop()
      }
      late.opens
        .then(
          (it) => {
            winner ??= late.file
            first ??= it
            opened.resolve(first)
          },
          // The stall was logged when this file yielded its turn.
          () => {},
        )
        .finally(() => going.delete(late))
    },
    /** What `work` gives, unless a slow file opens before it. It still waits for the
     * slow ones that go before what it gave, which is none when it failed. */
    async beside<B>(
      work: Promise<B>,
      goesBefore: (file: F, it: B | undefined) => boolean | number,
      /** Whether another list has its turn after one that failed, or that gave no
       * film: the slow ones go on beside that one too. */
      goesOn: (it?: B) => boolean = () => false,
    ) {
      let isLeft = false
      const own = work.then(
        async (it) => {
          isLeft = goesOn(it)
          if (isLeft) return it
          return (await rest((file) => goesBefore(file, it))) ?? it
        },
        async (error: unknown) => {
          isLeft = goesOn()
          if (isLeft) throw error
          const late = await rest((file) => goesBefore(file, undefined))
          if (late === undefined) throw error
          return late
        },
      )
      try {
        return await Promise.race([own, opened.promise])
      } finally {
        if (!isLeft) stop()
        // Once a file has won, cancellation of the losing work is expected.
        own.catch(() => {})
      }
    },
  }
}
export type LateFiles<F, A> = ReturnType<typeof lateFiles<F, A>>
