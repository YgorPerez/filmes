// The list of TVs over the film or its page (#4937): the open ones, and the
// ones the Motor do filmes of this computer opens Finder on. The rules are the
// app's (`choose-tv.ts`); it loads with the remote.
import { chooseTv, type SendStep, type TvList } from '@filmes/finder/choose-tv'
import { finderLinks, NO_APP } from '@filmes/finder/handoff'
import type { TvTitle } from '@filmes/finder/live'
import { metLocalService, motorInstallers } from '@filmes/finder/local-service'
import { motorTvs } from '@filmes/finder/motor-tvs'
import { COMPUTER, tvOpener } from '@filmes/finder/open-tv'
import { browserStorage } from '@filmes/finder/settings'
import { watchOnTv } from '@filmes/finder/watch-on-tv'
import type { tvInApp } from '@filmes/finder/web-player'
import type { BrowserLink } from './browser-link'

type TvInApp = typeof tvInApp

/** This browser found the Motor before, so it may ask it for TVs. */
export const metMotor = () => metLocalService(browserStorage())

/** An Android phone, where the Finder app opens the TV (#4937). */
export const hasApp = () => finderLinks({ film: '' }).length > 0

const IN_APP = 'Outra TV, pelo app do Finder'

/** Leaves to the app by `link`. `missing`: the app is not on this phone, which
 * Android says by the address of the page it stays on. */
function openApp(link: string, missing: () => void) {
  function changed() {
    if (location.hash !== '#' + NO_APP) return
    stop()
    // Not a place of the page: a reload, or Back, has nothing to say again.
    history.replaceState(history.state, '', location.pathname + location.search)
    missing()
  }
  const stop = () => removeEventListener('hashchange', changed)
  addEventListener('hashchange', changed)
  location.assign(link)
  return stop
}

/** The app is not on this phone. */
const NOT_INSTALLED =
  'O app do Finder não está neste celular. Com ele, o Finder abre também nas TVs em que está fechado.'

/** The app on this phone takes the title to the TV (#4937), from the place the
 * server holds for it. Returns how to stop waiting to hear that the app is not
 * here; undefined when nothing opened. */
export async function leaveToApp(
  title: Parameters<TvInApp>[0],
  position: number | undefined,
  {
    going,
    unsaved,
    missing,
  }: {
    /** She may have given up meanwhile. */
    going: () => boolean
    unsaved: () => void
    missing: (words: string) => void
  },
) {
  const { tvInApp } = await import('@filmes/finder/web-player')
  const link = await tvInApp(title, position)
  if (!going()) return
  if (!link) return unsaved()
  return openApp(link, () => missing(NOT_INSTALLED))
}

/** Whether the list also has TVs whose Finder is closed, or says how it would:
 * on a computer the Motor runs on. */
export const searchesTvs = () => metMotor() || motorInstallers().length > 0

const none = () => undefined

/** What opens Finder on a TV from this computer; none where nothing does. */
function opensFrom({ link, viewer }: BrowserLink) {
  if (!searchesTvs()) return
  const motor = motorTvs(
    viewer.household,
    (frame) => {
      opener.receive(frame)
    },
    { met: metMotor },
  )
  const opener = tvOpener(
    link,
    (action, body) => motor.act(action, body),
    COMPUTER,
  )
  return { opener, close: () => motor.close() }
}

export function tvList(
  connection: BrowserLink,
  {
    show,
    tell,
    casts,
    listsCast,
    cast,
  }: {
    show: (list: { step: 'list' } & TvList) => void
    tell: (step: SendStep) => void
    casts: () => boolean
    listsCast?: boolean
    cast: (title: TvTitle) => void
  },
  /** A Chromecast in the place of the Casa's TVs (#4029): nothing is searched. */
  alone = false,
) {
  const { link } = connection
  const state = { open: false }
  const opens = alone ? undefined : opensFrom(connection)
  const tvs = chooseTv(
    link,
    watchOnTv(link, { ask: none, say: none }),
    opens?.opener,
    { tell, changed: draw, casts, listsCast, cast },
  )
  function draw() {
    if (!state.open) return
    const list = tvs.list()
    if (!alone && hasApp()) {
      const { choices } = list
      const after = choices.filter(({ route }) => route !== 'finder')
      const open = choices.slice(0, choices.length - after.length)
      list.choices = [...open, { route: 'app', label: IN_APP }, ...after]
    }
    show({ step: 'list', ...list })
  }
  const unsubscribe = link.subscribe(draw)
  return {
    ...tvs,
    open() {
      state.open = true
      tvs.search(true)
      draw()
    },
    /** `picked`: a TV the search found, which the setup starts from. */
    shut(picked = false) {
      if (!state.open) return
      state.open = false
      if (!picked) tvs.search(false)
    },
    isOpen: () => state.open,
    rest() {
      unsubscribe()
      opens?.close()
    },
  }
}
