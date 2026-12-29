import { deviceReason } from './app-failure-report.ts'
import { isPageRead } from './app-reads.ts'
import { isOnline } from './connection.ts'
import { reportFailure } from './failure-report.ts'
import { watchOpenings, type OpeningPlace } from './openings.ts'
import { routePlace } from './routes.ts'

// Which screens of the app are slow to open (#3167), on the phone and on the TV: the page she asked for (`open`,
// use-screen.ts), Explorar's and Buscar's results, and what a page reads once it is up (`listRead`). The site's
// page-openings.ts. Only reads of a screen come here: never a play, a Download, an import or a change she saves.

/** The path of the page she is on, and who is there. */
let here: { path: string; watchers: readonly string[] } = {
  path: '/',
  watchers: [],
}
export const atPlace = (place: typeof here) => void (here = place)

let seen = true
const openings = watchOpenings({
  now: () => performance.now(),
  counts: () => seen,
  tell: (failure) => reportFailure(failure, here.watchers),
})

/** The app is on the screen, or behind another one or the player. */
export function screenSeen(is: boolean) {
  seen = is
  openings.moved()
}

/** The server did not answer: the time so far was without a connection. */
export const connectionLost = openings.lost

/** She left the page on its way. */
export const leaveOpening = openings.leave

/** She asked for a screen, on its way to `path`. Call what it gives with the
 * path of the screen that came, or `failed` with the error. */
export function screenOpening(path?: string) {
  const key = {}
  let to = path
  openings.page(key, () => routePlace(to ?? here.path))
  const opened = (came = path, answered = true) => {
    to = came
    openings.done(key, answered)
  }
  return Object.assign(opened, {
    /** It did not open: a Relatório de falha says why, unless she had left it
     * by then (`waited` false). */
    failed(error: unknown, waited = true) {
      opened(undefined, false)
      if (!waited) return
      reportFailure(
        {
          operation: 'page',
          ...routePlace(path ?? here.path),
          error,
          steps: [
            {
              step: 'open_page',
              ago: 0,
              reason: isOnline()
                ? deviceReason(error, 'page')
                : 'no_connection',
            },
          ],
        },
        here.watchers,
      )
    },
  })
}

type Body = Record<string, unknown>

/** `call`, which asks the server for `action` and gives its JSON, with each
 * page's read timed (#4867). No header crosses the bridge, so a read with a
 * body asks for the server's own time and the wait before it (#5288), and
 * they come in the answer. */
export const timedReads =
  (call: (action: string, body: string | null) => Promise<string>) =>
  async (action: string, body?: Body) => {
    if (!isPageRead(action, body))
      return JSON.parse(await call(action, body ? JSON.stringify(body) : null))
    const read = openings.read()
    const text = await call(
      action,
      body
        ? JSON.stringify({ ...body, serverTime: true, serverWait: true })
        : null,
    ).catch((error: unknown) => {
      read.gone()
      throw error
    })
    const took = read.came()
    const answer = JSON.parse(text)
    const { serverMs: server, serverWaitMs: serverWait }: Body = answer ?? {}
    if (typeof server === 'number') {
      took(server, typeof serverWait === 'number' ? serverWait : undefined)
      // The page is the same whatever its answer took.
      delete answer.serverMs
      delete answer.serverWaitMs
    }
    return answer
  }

const place: OpeningPlace = () => routePlace(here.path)

/** The page she is on waits for `read`; returns how to say that she left. */
export function listRead(read: Promise<unknown>) {
  const key = {}
  openings.list(key, place)
  const done = () => openings.done(key)
  void read.then(done, () => {
    if (!isOnline()) connectionLost()
    done()
  })
  return done
}
