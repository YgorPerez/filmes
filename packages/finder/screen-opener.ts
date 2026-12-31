// How a page opens, inside the limit of every page (#3170), and how the one she is on is read again. Apart from the
// hook (`use-screen.ts`), so that the tests run it.
import { startTransition } from 'react'
import { connectionLost, screenOpening } from './app-openings.ts'
import type { OpenOptions, Screen, ScreenLoader } from './app-screens.ts'
import type { LoginPage, screenNavigation } from './client.ts'
import { isOnline } from './connection.ts'
import { freshScreen, opening, screenTab } from './loading.ts'
import { deadline, PAGE_LIMIT_MS } from './page-read.ts'
import { openingPath, screenPath } from './routes.ts'

const codeOf = (error: unknown) =>
  error instanceof Object && 'code' in error ? error.code : undefined

/** `entrance`: where a device without a Casa starts, when it is not the login
 * itself. */
export function screenOpener({
  navigation,
  setScreen,
  television,
  entrance,
}: {
  navigation: Pick<ReturnType<typeof screenNavigation>, 'begin'>
  setScreen: (next: Screen | ((current: Screen) => Screen)) => void
  television: boolean
  entrance?: ((login: LoginPage) => Promise<Screen>) | undefined
}) {
  let reading:
    | {
        load: ScreenLoader
        isCurrent: () => boolean
        pending: boolean
        fresh: boolean
      }
    | undefined
  let came: (() => void) | undefined
  /** A kept page came newer (#2152): the page she is on reads it again,
   * without the skeleton. */
  async function reread() {
    const last = reading
    if (!last?.isCurrent()) return
    if (last.pending) {
      last.fresh = true
      return
    }
    const next = await last.load(last.isCurrent).catch(
      // She keeps the page she sees, and its next opening asks again. What
      // failed was only this second read: the newer copy that asked for it
      // had just come from the server.
      () => undefined,
    )
    if (next && last.isCurrent())
      setScreen((current) => freshScreen(current, next))
  }
  async function open(load: ScreenLoader, options: OpenOptions = {}) {
    const { shelves = false, instead, late = false } = options
    const current = navigation.begin()
    // Nothing it still does after the limit reaches her, unless it is a
    // profile, which opens late while she is still there.
    let over = false
    const isCurrent = () => (late || !over) && current()
    const wanted = () => !over || isCurrent()
    // Even without the shelves option, choosing viewers can return a
    // saved shelf after sessions finish. Remember updates until we know
    // the screen: replaying Ajustes would restart approval (#5057).
    const page = { load, isCurrent, pending: true, fresh: false }
    reading = page
    // The way in for a device without a Casa is part of the same page, and
    // of its limit.
    const answer = async () => {
      const result = await load(isCurrent, wanted).catch(
        (error: unknown): Screen => {
          if (shelves && codeOf(error) === 'pair') return { kind: 'login' }
          throw error
        },
      )
      return entrance && result.kind === 'login' && isCurrent()
        ? entrance(result)
        : result
    }
    setScreen((current) => opening(current, options))
    const opened = screenOpening(openingPath(options))
    const read = answer()
    let result: Screen
    try {
      result = await deadline(read, PAGE_LIMIT_MS)
    } catch (error) {
      const offline = !isOnline()
      if (isCurrent() && offline) connectionLost()
      const here = isCurrent()
      opened.failed(error, here)
      over = true
      if (!here) return
      const kept = instead
        ? // The page that failed was told just now (`opened.failed`), and its
          // error is what she sees when this has nothing for her either.
          await deadline(instead(), 1000).catch(() => undefined)
        : undefined
      if (!current()) return
      setScreen(
        (before) =>
          kept ?? {
            kind: 'error',
            ...(offline && { waiting: { load, options } }),
            tab: screenTab(before),
          },
      )
      if (late)
        void read.then(
          (result) => {
            if (!isCurrent()) return
            setScreen((now) => (now.kind === 'error' ? result : now))
            shown(result)
          },
          // It failed after all: the error is on the screen, and whoever read
          // it told why.
          () => undefined,
        )
      return
    }
    const drew = () => opened(screenPath(result, television))
    if (!isCurrent()) return drew()
    came = drew
    // The phone's tabs are up while her shelves come (#2170): a tap gets in
    // while React builds Início, instead of waiting for all of it (#5054).
    if (shelves && !television) startTransition(() => setScreen(result))
    else setScreen(result)
    shown(result)

    /** What it opened stays the page to read again, when it is one. */
    function shown(result: Screen) {
      if (result.kind !== 'shelf' && result.kind !== 'profiles') {
        reading = undefined
        return
      }
      page.pending = false
      if (page.fresh) void reread()
    }
  }
  return {
    open,
    reread,
    /** The page it opened is drawn: the drawing is part of it (#4867). */
    drawn(this: void) {
      came?.()
      came = undefined
    },
  }
}
