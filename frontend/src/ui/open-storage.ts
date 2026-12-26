/** The browser's storage, or null when it is missing or blocked (a private
 * window, the T3 Code frame): then nothing is kept and nothing is said. */
export function openStorage(): Storage | null {
  try {
    const store = window.localStorage
    // It stays there: the same value again is no change, so the other tabs
    // hear nothing. They open the storage at each change, and two tabs that
    // both changed it would wake each other for ever (#3788).
    store.setItem('filmes-cartaz:probe', '1')
    return store
  } catch {
    return null
  }
}
