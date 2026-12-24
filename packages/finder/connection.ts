// Whether this device has a connection (#3170). A failed read does not say: the server that broke and the network that
// is gone fail alike. With no connection a page waits, and opens by itself when it returns.

let connected = () => true
const waiting = new Set<() => void>()

/** Where the answer comes from: Android's network, on a device. */
export const receiveConnection = (read: () => boolean) =>
  void (connected = read)

export const isOnline = () => connected()

/** The connection returned: what waited for it opens. */
export function connectionBack() {
  for (const open of waiting) open()
}

/** Runs `open` when the connection returns, at once when it already did;
 * gives how to stop waiting. */
export function whenBack(open: () => void) {
  waiting.add(open)
  if (connected()) open()
  return () => void waiting.delete(open)
}
