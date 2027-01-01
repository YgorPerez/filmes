// The links of `kept-links.ts` forgotten, apart from it: every page of the site
// loads this, and only the player the rest.

export const CODE_KEY = 'finder:playback-code'
export const PICKER_KEY = 'finder:playback-picker'

type CodeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> &
  Partial<Pick<Storage, 'key' | 'length'>>

export function codeKeys(storage: CodeStorage, slot: string) {
  const keys: string[] = []
  for (let i = 0; i < (storage.length ?? 0); i++) {
    const key = storage.key?.(i)
    if (key?.startsWith(slot + '/')) keys.push(key)
  }
  return keys
}

function clearSlot(storage: CodeStorage, slot: string) {
  storage.removeItem(slot)
  for (const key of codeKeys(storage, slot)) storage.removeItem(key)
}

// Only logout moves this pointer. A writer suspended in another tab can
// finish in its old slot but cannot publish into the next login.
export function codeSlot(storage: CodeStorage, base: string) {
  const generation = storage.getItem(base + ':generation')
  return generation ? base + ':' + generation : base
}

export function forgetCodes(storage: CodeStorage, base: string) {
  const slot = codeSlot(storage, base)
  // Make room even if the browser was at its quota.
  clearSlot(storage, slot)
  try {
    const generation = Array.from(
      crypto.getRandomValues(new Uint32Array(4)),
    ).join('.')
    storage.setItem(base + ':generation', generation)
  } finally {
    clearSlot(storage, slot)
  }
}

export const LINKS_KEY = 'finder:links'
/** The files of `set-aside-files.ts`. */
export const SET_ASIDE_KEY = 'finder:set-aside'
/** The subtitles of `undone-subtitles.ts`. */
export const UNDONE_KEY = 'finder:undone-subtitles'
/** The speeds of `network-speed.ts`. */
export const NETWORK_SPEED_KEY = 'finder:network-speed'

export function forgetLinks(storage: Pick<Storage, 'removeItem'> | undefined) {
  try {
    storage?.removeItem(LINKS_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}

/** Signing out, or leaving the Casa: also the files known to lack a language,
 * which are the browser's and stay when only the profile changes (#4891), the
 * subtitles undone (#5828), and what its network brought (#5448). */
export function forgetFiles(storage: CodeStorage | undefined) {
  forgetLinks(storage)
  try {
    storage?.removeItem(PICKER_KEY)
    if (storage) forgetCodes(storage, CODE_KEY)
  } catch {
    // Storage may be denied even when other browser features work.
  }
  try {
    storage?.removeItem(SET_ASIDE_KEY)
    storage?.removeItem(UNDONE_KEY)
    storage?.removeItem(NETWORK_SPEED_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}
