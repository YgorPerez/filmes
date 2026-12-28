// Assistir na TV (#4023), on a title's page: one connection to the Casa's TVs
// for as long as the page is open. What it asks and says is the app's
// (`watch-on-tv.ts`), with the waits of Ver na TV (`hand-to-tv.ts`).
import { handToTv, tvOpen } from '@filmes/finder/hand-to-tv'
import { watchOnTv, WHICH_TV } from '@filmes/finder/watch-on-tv'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import {
  overFilm,
  titleOf,
  type Handing,
  type Shown,
  type Through,
} from './handing'

/** The title of the page, or an episode of it. */
export type Sent = Pick<Handing, 'film' | 'episode' | 'details'>
/** The TV has the title, and this is the connection that controls it. */
export type Accepted = (connection: BrowserLink) => void

const none = () => undefined

export function sending(
  viewer: Viewer,
  {
    offer,
    show,
  }: { offer: (open: boolean) => void; show: (shown?: Shown) => void },
  /** A Chromecast in the place of the Casa's TVs (#4030). */
  through?: Through,
) {
  const connection = through?.connection ?? browserLink(viewer)
  const { link } = connection
  const over = overFilm(show)
  let accepted: Accepted | undefined
  let closed = false
  const hand = handToTv(
    link,
    watchOnTv(link, { ask: none, say: none }),
    (step) => {
      if (step.step === 'refused') return over.refused(step.words)
      if (step.step !== 'accepted') return over.show(step, hand.late)
      over.clear()
      accepted?.(connection)
    },
  )
  const unsubscribe = link.subscribe(() => offer(tvOpen(link) === true))
  const rest = connection.watch()
  // A page nobody looks at holds no connection, unless it controls a TV.
  const seen = () => (document.hidden ? link.pause() : link.resume())
  document.addEventListener('visibilitychange', seen)
  return {
    /** `position`: the place to go on from, when who sends knows it better
     * than the server. */
    async send(title: Sent, then: Accepted, position?: number) {
      accepted = then
      const going = titleOf(title, position)
      const there = await through?.connect(() => going[0])
      if (closed || there?.is === 'cancelled') return
      if (there?.is === 'failed') return over.refused(there.words)
      hand.start(...going, WHICH_TV)
    },
    answer: (id: number) => hand.answer(id),
    cancel() {
      hand.cancel()
      over.clear()
    },
    /** The page closed. */
    rest() {
      closed = true
      document.removeEventListener('visibilitychange', seen)
      hand.cancel()
      unsubscribe()
      over.clear()
      rest()
    },
  }
}
