/** Who hears that something changed. `listen` is what `useSyncExternalStore`
 * takes: it returns how to stop. */
export function listeners() {
  const hearing = new Set<() => void>()
  return {
    listen(this: void, listener: () => void) {
      hearing.add(listener)
      return () => void hearing.delete(listener)
    },
    tell(this: void) {
      for (const listener of hearing) listener()
    },
  }
}
