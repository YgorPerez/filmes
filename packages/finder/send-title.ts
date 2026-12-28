import { castPath } from './cast-address.ts'
import { chooseTv, type SendStep, type TvList } from './choose-tv.ts'
import { openTvs } from './hand-to-tv.ts'
import type { TvTitle } from './live.ts'
import { closedTvs, type tvOpener } from './open-tv.ts'
import { NO_CHROME } from './player-to-tv.ts'
import type { remoteLink, RemoteTv } from './remote-link.ts'
import type { watchOnTv } from './watch-on-tv.ts'
import type { WholeTvFrame } from './whole-tv.ts'

// Assistir na TV from a title's page, and Ver na TV from the site in this
// phone's browser (#4937): the same list the player has (`choose-tv.ts`), over
// the app's pages.

export type SendTitleStep =
  | ({ step: 'list' } & TvList)
  | Exclude<SendStep, { step: 'wait' | 'refused' | 'accepted' }>
  | { step: 'wait'; words: string }
  | { step: 'refused'; words: string }

export function titleSender(
  link: ReturnType<typeof remoteLink>,
  play: ReturnType<typeof watchOnTv>,
  opener: ReturnType<typeof tvOpener>,
  {
    list,
    accepted,
    chrome,
    after,
  }: {
    /** Asks the native side for the TVs this phone was set up on. */
    list: () => void
    /** `direct`: the title came from the site. */
    accepted: (direct: boolean) => void
    /** Opens a page of the site in Chrome; false when Chrome is not there. */
    chrome: (path: string) => Promise<boolean>
    after: (run: () => void, ms: number) => () => void
  },
) {
  type Picking = {
    title: TvTitle
    name: string
    direct: boolean
    /** She chose, or the only TV was taken. */
    chosen?: boolean
  }
  let picking: Picking | undefined
  let shown: SendTitleStep | undefined
  let setups: readonly RemoteTv[] | undefined
  let stopTimer = () => {}
  const listeners = new Set<() => void>()
  const tvs = chooseTv(link, play, opener, {
    tell,
    changed: draw,
    casts: link.casts,
    listsCast: false,
    cast: (sent) => void castInstead(sent),
  })
  link.subscribe(draw)

  function show(step?: SendTitleStep) {
    stopTimer()
    stopTimer = () => {}
    shown = step
    for (const listener of listeners) listener()
  }
  /** Chrome casts it, in the page of the site that does (#4030). */
  async function castInstead(title: TvTitle) {
    const mine = picking
    const opened = await chrome(castPath(title))
    // Closed, or another title, meanwhile.
    if (!mine || picking !== mine) return
    if (!opened) return show({ step: 'refused', words: NO_CHROME })
    picking = undefined
    show()
  }
  function tell(step: SendStep) {
    if (!picking) return
    if (step.step === 'accepted') {
      const { direct } = picking
      picking = undefined
      show()
      return accepted(direct)
    }
    if (step.step === 'refused')
      return show({ step: 'refused', words: step.words })
    if (step.step !== 'wait') return show(step)
    show({ step: 'wait', words: step.words })
    stopTimer = after(() => tvs.late(), step.seconds * 1000)
  }
  /** The site's tap was already hers: with one TV known in all, it needs no
   * other. */
  function onlyOne() {
    const open = openTvs(link)
    if (!open || !setups) return
    const [id, ...others] = new Set([...open, ...setups].map((tv) => tv.id))
    if (id === undefined || others.length) return
    if (open.some((tv) => tv.id === id)) return { id }
    const [closed] = closedTvs(
      open,
      opener.near().filter((each) => each.tv === id),
    )
    return closed && { service: closed.service }
  }
  function draw() {
    if (!picking || picking.chosen) return
    const only = picking.direct ? onlyOne() : undefined
    if (only) return pick(only)
    show({ step: 'list', ...tvs.list() })
  }
  function pick(tv: { id?: string; service?: string }) {
    if (!picking || picking.chosen) return
    picking.chosen = true
    // What the search found is what the setup starts from; an open TV ends it.
    if (tv.service === undefined) tvs.search(false)
    tvs.start(picking.title, picking.name, tv)
  }
  function close() {
    if (!picking) return
    const { chosen } = picking
    picking = undefined
    if (!chosen) tvs.search(false)
    tvs.cancel()
    show()
  }
  return {
    shown: () => shown,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    open(title: TvTitle, name: string, direct = false) {
      close()
      picking = { title, name, direct }
      setups = undefined
      list()
      tvs.search(true)
      draw()
    },
    receive(frame: WholeTvFrame) {
      if (frame.type !== 'setups') return
      setups = frame.tvs
      draw()
    },
    pick,
    code: (typed: string) => tvs.code(typed),
    answer: (index: number) => tvs.answer(index),
    close,
  }
}
