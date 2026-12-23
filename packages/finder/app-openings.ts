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
 * path of the screen that came, or with none when it failed. */
export function screenOpening(path?: string) {
  const key = {}
  let to = path
  openings.page(key, () => routePlace(to ?? here.path))
  return (came = path) => {
    to = came
    openings.done(key)
  }
}

const place: OpeningPlace = () => routePlace(here.path)

/** Whether a read failed for want of a connection. */
export const isOffline = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'offline'

/** The page she is on waits for `read`; returns how to say that she left. */
export function listRead(read: Promise<unknown>) {
  const key = {}
  openings.list(key, place)
  const done = () => openings.done(key)
  void read.then(done, (error: unknown) => {
    if (isOffline(error)) connectionLost()
    done()
  })
  return done
}
