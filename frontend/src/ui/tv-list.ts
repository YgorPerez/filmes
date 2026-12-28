// The list of TVs over the film or its page (#4937): the open ones, and the
// ones the Motor do filmes of this computer opens Finder on. The rules are the
// app's (`choose-tv.ts`); it loads with the remote.
import { chooseTv, type SendStep, type TvList } from '@filmes/finder/choose-tv'
import type { TvTitle } from '@filmes/finder/live'
import { metLocalService, motorInstallers } from '@filmes/finder/local-service'
import { motorTvs } from '@filmes/finder/motor-tvs'
import { COMPUTER, tvOpener } from '@filmes/finder/open-tv'
import { browserStorage } from '@filmes/finder/settings'
import { watchOnTv } from '@filmes/finder/watch-on-tv'
import type { BrowserLink } from './browser-link'

/** This browser found the Motor before, so it may ask it for TVs. */
export const metMotor = () => metLocalService(browserStorage())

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
    cast,
  }: {
    show: (list: { step: 'list' } & TvList) => void
    tell: (step: SendStep) => void
    casts: () => boolean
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
    { tell, changed: draw, casts, cast },
  )
  function draw() {
    if (state.open) show({ step: 'list', ...tvs.list() })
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
