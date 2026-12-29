// The files that took their share of the time of a request (`stalled-file.ts`), and
// go on beside the next one: the first that opens plays. When every link takes
// longer than half of the time, a file that was cut there would never open, and
// neither would the next (#4669).

/** One of them: what opens it, and what lets go of it. */
type Late<F, A> = { file: F; opens: Promise<A>; stop: () => void }

export function lateFiles<F, A>() {
  const going = new Set<Late<F, A>>()
  const over = new AbortController()
  const opened = Promise.withResolvers<A>()
  let first: A | undefined
  /** The first that opens of those that `matter`, once each had its time. */
  async function rest(matter: (file: F) => boolean) {
    for (;;) {
      const left = [...going].filter(({ file }) => matter(file))
      if (first !== undefined || !left.length) return first
      // A rejection was already recorded as a stall. Only completion matters here.
      await Promise.race(left.map(({ opens }) => opens.catch(() => {})))
    }
  }
  return {
    /** Ends what goes on once the request has its answer. */
    over: over.signal,
    /** `opens` goes on. One that fails says no more than that it was slow. */
    keep(late: Late<F, A>) {
      going.add(late)
      late.opens
        .then(
          (it) => {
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
      goesBefore: (file: F, it: B | undefined) => boolean,
    ) {
      const own = work.then(
        async (it) => (await rest((file) => goesBefore(file, it))) ?? it,
        async (error: unknown) => {
          const late = await rest((file) => goesBefore(file, undefined))
          if (late === undefined) throw error
          return late
        },
      )
      try {
        return await Promise.race([own, opened.promise])
      } finally {
        over.abort()
        for (const { stop } of going) stop()
        // Once a file has won, cancellation of the losing work is expected.
        own.catch(() => {})
      }
    },
  }
}
export type LateFiles<F, A> = ReturnType<typeof lateFiles<F, A>>
