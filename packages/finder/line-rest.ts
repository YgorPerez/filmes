// What follows the TV's remote down a column (#3966) waits for it to rest on a
// line: the ones she passes over cost nothing, however fast she goes.

/** How long the remote is on a line before what it says opens beside it. */
const REST_MS = 200

/** Tells `opens` the line the remote rests on. */
export function lineRest<Key>(opens: (line: Key) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => clearTimeout(timer)
  return {
    /** The remote got to that line. */
    on(line: Key) {
      stop()
      timer = setTimeout(() => opens(line), REST_MS)
    },
    stop,
  }
}
