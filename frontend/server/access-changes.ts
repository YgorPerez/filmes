// A Casa that took a device out (#3373): the live connections check their
// devices then, instead of on their next round. It says which Casa and never
// which device, since only the app's answer to that device's own token says
// that it left.

type Listener = (household: string) => void

const KEY = Symbol.for('finder.access-changes')
/** The process's listeners, shared by the pages and the WebSocket handler,
 * whichever bundle each one is in. */
function listeners() {
  const global = globalThis as { [KEY]?: Set<Listener> }
  return (global[KEY] ??= new Set())
}

export const onAccessChange = (listener: Listener) => {
  listeners().add(listener)
}

export function accessChanged(household: string) {
  for (const listener of listeners()) listener(household)
}
