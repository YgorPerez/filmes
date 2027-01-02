// The Web Locks of one browser, as its pages share them: a lock is its page's
// until what it waits for ends, or until the page dies.

type Asked = (lock: { name: string } | null) => unknown

/** Gives a page of the browser: `open` makes it the one that runs, and `dies`
 * takes it away with no event, as a crash does. */
export function pageLocks() {
  const held = new Map<string, object>()
  const queue: (() => void)[] = []
  const next = () => queue.splice(0).forEach((again) => again())
  return function page() {
    const mine = {}
    let dead = false
    function request(
      name: string,
      options: { ifAvailable?: boolean } | Asked,
      run?: Asked,
    ): Promise<unknown> {
      const asked = typeof options === 'function' ? options : run!
      const now = typeof options !== 'function' && options.ifAvailable
      return new Promise((resolve, reject) => {
        const grant = () => {
          if (dead) return
          if (held.has(name)) {
            if (now) resolve(asked(null))
            else queue.push(grant)
            return
          }
          held.set(name, mine)
          Promise.resolve(asked({ name }))
            .finally(() => {
              if (held.get(name) === mine) held.delete(name)
              next()
            })
            .then(resolve, reject)
        }
        queueMicrotask(grant)
      })
    }
    return {
      open: () =>
        Object.defineProperty(navigator, 'locks', {
          value: { request },
          configurable: true,
        }),
      dies() {
        dead = true
        for (const [name, page] of held) if (page === mine) held.delete(name)
        next()
      },
    }
  }
}

/** A browser from before Web Locks, as an old TV's. */
export const noLocks = () =>
  Object.defineProperty(navigator, 'locks', {
    value: undefined,
    configurable: true,
  })
export const realLocks = () => Reflect.deleteProperty(navigator, 'locks')
