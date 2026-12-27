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

// Someone was put in a Casa (#3671): whoever sends the Avisos sends hers then,
// instead of on the daily run.

const NEWCOMER = Symbol.for('finder.newcomers')
function newcomerListeners() {
  const global = globalThis as { [NEWCOMER]?: Set<() => void> }
  return (global[NEWCOMER] ??= new Set())
}

export const onNewcomer = (listener: () => void) => {
  newcomerListeners().add(listener)
}

export function newcomerAdded() {
  for (const listener of newcomerListeners()) listener()
}

// A Casa asked for the Chave do Finder (#4022): whoever sends the Avisos tells
// the admins then.

const KEY_REQUEST = Symbol.for('finder.key-requests')
function keyRequestListeners() {
  const global = globalThis as { [KEY_REQUEST]?: Set<Listener> }
  return (global[KEY_REQUEST] ??= new Set())
}

export const onKeyRequest = (listener: Listener) => {
  keyRequestListeners().add(listener)
}

export function keyRequested(household: string) {
  for (const listener of keyRequestListeners()) listener(household)
}
