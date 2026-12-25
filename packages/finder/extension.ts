// The browser extension that lets this page read a Real-Debrid link
// (packages/extension, #3116): whether it is here, and where to offer it.

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/** Its version, which its script leaves on the page before anything runs;
 * undefined without it. */
export const extensionVersion = () =>
  typeof document === 'undefined'
    ? undefined
    : document.documentElement.dataset.finderExtension

/** The links the page failed to read with it: not tried again. */
const unread = new Set<string>()

export const leaveLink = (link: string) => void unread.add(link)

/** Whether the page reads this Real-Debrid link by itself. */
export const readsLink = (link: string) =>
  extensionVersion() !== undefined && !unread.has(link)

const unreadKey = (household: string) => `finder-unread-links:${household}`

/** Remembers that the Casa has a debrid whose links the extension does not
 * read: it reads Real-Debrid's alone. */
export function rememberUnreadLinks(
  storage: Storage | undefined,
  household: string,
) {
  try {
    storage?.setItem(unreadKey(household), '1')
  } catch {
    // Without storage, the page takes the extension to read every link.
  }
}

/** Whether the extension reads the Casa's links, as far as this browser saw.
 * One that saw another debrid there leaves it to the server to tell. */
export function readsEveryLink(
  storage: Storage | undefined,
  household: string,
) {
  if (extensionVersion() === undefined) return false
  try {
    return storage?.getItem(unreadKey(household)) !== '1'
  } catch {
    // The same as a storage with nothing in it.
    return true
  }
}

/** The same link with a name that says nothing: a download manager takes an
 * address that ends in `.mkv`, and Real-Debrid ignores the name. */
export function neutralLink(link: string) {
  const url = new URL(link)
  url.pathname = url.pathname.replace(/[^/]*$/, 'f')
  return url.href
}

/** A Chrome, Edge or Brave on a computer: a phone or a TV has the app. */
export const canInstallExtension = (agent = navigator.userAgent) =>
  /Chrome\//.test(agent) && !/Android|Mobile|TV|Web0S/i.test(agent)

export const extensionPage = (id: string) =>
  `https://chromewebstore.google.com/detail/${id}`

const DECLINED_KEY = 'finder-extension-declined'

function declinedExtension(storage: Storage | undefined) {
  try {
    return storage?.getItem(DECLINED_KEY) === '1'
  } catch {
    return false
  }
}

export function declineExtension(storage: Storage | undefined) {
  try {
    storage?.setItem(DECLINED_KEY, '1')
  } catch {
    // Without storage, it is offered again in the next play.
  }
}

/** Whether the player may offer it: not here yet, a browser that takes it,
 * and she has not said no. */
export const offersExtension = (storage: Storage | undefined) =>
  !extensionVersion() && canInstallExtension() && !declinedExtension(storage)

/** Whether the page can read `link` now: the extension works as soon as it
 * is installed, and its script only runs in a page opened after that. */
async function readable(link: string, signal: AbortSignal) {
  try {
    const headers = { range: 'bytes=0-0' }
    const answer = await fetch(neutralLink(link), { headers, signal })
    await answer.body?.cancel()
    return answer.ok
  } catch {
    return false
  }
}

/** After she goes to install it: each time she is back at this page, asks
 * whether it reads `link`, and calls `arrived` once it does. */
export function awaitExtension(link: string, arrived: () => void) {
  const stop = new AbortController()
  const { signal } = stop
  const ask = async () => {
    if (document.hidden || !(await readable(link, signal)) || signal.aborted)
      return
    stop.abort()
    arrived()
  }
  window.addEventListener('focus', () => void ask(), { signal })
  document.addEventListener('visibilitychange', () => void ask(), { signal })
  return () => stop.abort()
}
