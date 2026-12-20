/** The browser's storage, or null when it is missing or blocked (a private
 * window, the T3 Code frame): then nothing is kept and nothing is said. */
export function openStorage(): Storage | null {
  try {
    const store = window.localStorage
    const probe = 'filmes-cartaz:probe'
    store.setItem(probe, '1')
    store.removeItem(probe)
    return store
  } catch {
    return null
  }
}
