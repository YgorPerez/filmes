import type { FailureFile } from './failure-report'

type Link = NonNullable<FailureFile['link']>

/** Reads the first byte of a file's link, as the page: whether it may, and
 * what came. Nothing of the address is in the answer. */
export async function readLink(url: string, signal?: AbortSignal) {
  const limit = AbortSignal.timeout(4000)
  try {
    const { status, headers, body } = await fetch(url, {
      headers: { Range: 'bytes=0-0' },
      credentials: 'omit',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
    void body?.cancel().catch(() => undefined)
    const [said] = (headers.get('content-type') ?? '').split(';')
    const type = said!.trim().toLowerCase()
    return {
      // A dead link may answer a web page in place of the video (#4866).
      readable: type !== 'text/html',
      status,
      type: type || undefined,
      ranges: status === 206,
    } satisfies Link
  } catch {
    return { readable: false } satisfies Link
  }
}

/** What the service worker, which keeps the video on the device, did with the
 * file at `url`. One from before this question says nothing. */
function askCache(url: string) {
  return new Promise<Link['cache']>((done) => {
    const worker = navigator.serviceWorker?.controller
    if (!worker) return done(undefined)
    const { port1, port2 } = new MessageChannel()
    const finish = (said: Link['cache']) => {
      window.clearTimeout(quiet)
      port1.close()
      done(said)
    }
    const quiet = window.setTimeout(() => finish('silent'), 1000)
    port1.onmessage = ({ data }) => finish(data as Link['cache'])
    try {
      worker.postMessage({ type: 'finder-video-said', url }, [port2])
    } catch {
      finish('silent')
    }
  })
}

/** What came of the link of a file that failed (#2926), read only once a
 * report may leave (`allowed`): nothing is read for nobody. `address` is
 * where the page reads it, when that is another name of the same file. */
export async function testLink(
  url: string,
  allowed: Promise<boolean>,
  address = url,
): Promise<Link | undefined> {
  const { href } = new URL(url, location.href)
  // Asked first: the next file takes this one's place in the cache. The
  // question stays in the browser.
  const said = askCache(href)
  if (!(await allowed)) return undefined
  const read = await readLink(new URL(address, href).href)
  return { ...read, cache: await said }
}
