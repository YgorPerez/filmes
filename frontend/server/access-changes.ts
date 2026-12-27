/** The listeners of one word, which the process has once: the pages and the
 * WebSocket handler share them, whichever bundle each one is in. */
function word<Said extends unknown[]>(name: string) {
  type Listener = (...said: Said) => void
  const key = Symbol.for(name)
  const listeners = () => {
    const global = globalThis as { [key: symbol]: Set<Listener> | undefined }
    return (global[key] ??= new Set())
  }
  return {
    on: (listener: Listener) => {
      listeners().add(listener)
    },
    say: (...said: Said) => {
      for (const listener of listeners()) listener(...said)
    },
  }
}

/** A Casa that took a device out (#3373): the live connections check their
 * devices then, instead of on their next round. It says which Casa and never
 * which device, since only the app's answer to that device's own token says
 * that it left. */
export const { on: onAccessChange, say: accessChanged } = word<
  [household: string]
>('finder.access-changes')

/** Someone was put in a Casa (#3671): whoever sends the Avisos sends hers then,
 * instead of on the daily run. */
export const { on: onNewcomer, say: newcomerAdded } =
  word<[]>('finder.newcomers')

/** A Casa asked for the Chave do Finder (#4022): whoever sends the Avisos tells
 * the admins then. */
export const { on: onKeyRequest, say: keyRequested } = word<
  [household: string]
>('finder.key-requests')
