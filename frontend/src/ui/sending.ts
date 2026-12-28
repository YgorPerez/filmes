// Assistir na TV (#4023), on a title's page: one connection to the Casa's TVs
// for as long as the page is open. What it asks and says is the app's
// (`watch-on-tv.ts`), with the waits of Ver na TV (`hand-to-tv.ts`).
import { tvOpen } from '@filmes/finder/hand-to-tv'
import { WHICH_TV } from '@filmes/finder/watch-on-tv'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import { castLink } from './cast-link'
import {
  castContext,
  castReceiver,
  hasDevice,
  type CastContext,
} from './cast-sender'
import {
  overFilm,
  titleOf,
  type Handing,
  type Picked,
  type Shown,
  type Through,
} from './handing'
import { hasApp, leaveToApp, metMotor, tvList } from './tv-list'

/** The title of the page, or an episode of it. */
export type Sent = Pick<Handing, 'film' | 'episode' | 'details'>
/** The TV has the title, and this is the connection that controls it. */
export type Accepted = (connection: BrowserLink) => void

/** The page around it. */
type Around = {
  offer: (open: boolean) => void
  show: (shown?: Shown) => void
}

/** The Chromecast a title goes to once a TV did not open (#4030): this browser
 * looks for one only while she sends, and the title goes by its connection. */
function pageCast(viewer: Viewer, { show }: Pick<Around, 'show'>) {
  let context: CastContext | undefined
  let hand: ReturnType<typeof sending> | undefined
  return {
    look() {
      const receiver = castReceiver()
      if (receiver)
        void castContext(receiver).then((found) => (context = found))
    },
    there: () => context !== undefined && hasDevice(context),
    /** From the tap itself: Chrome opens its choice of device in no other. */
    send(...sent: [Sent, Accepted, number?]) {
      if (!context) return
      hand?.rest()
      const [{ details, episode }] = sent
      const through = castLink(
        viewer,
        context,
        () => details && { title: details.title, code: episode?.code },
      )
      hand = sending(viewer, { offer: () => undefined, show }, through)
      void hand.send(...sent)
    },
    /** What sends to it now. */
    hand: () => hand,
    rest() {
      hand?.rest()
      hand = undefined
    },
  }
}

export function sending(
  viewer: Viewer,
  { offer, show }: Around,
  /** A Chromecast in the place of the Casa's TVs (#4030). */
  through?: Through,
  /** Of the browser that came in by the Casa. */
  shared?: FilmPlayerProps['shared'],
) {
  const connection = through?.connection ?? browserLink(viewer)
  const { link } = connection
  const over = overFilm(show)
  through?.onDelay((words) => show({ step: 'wait', words }))
  let accepted: Accepted | undefined
  let closed = false
  let forgetApp = () => {}
  /** The title the list is for. */
  let listed: [Sent, Accepted, number?] | undefined
  const chromecast = pageCast(viewer, { show })
  const tvs = tvList(
    connection,
    {
      show,
      tell(step) {
        if (step.step === 'refused') return over.refused(step.words)
        if (step.step === 'ask') through?.asked()
        if (step.step !== 'accepted') return over.show(step, late)
        over.clear()
        accepted?.(connection)
      },
      casts: chromecast.there,
      listsCast: false,
      cast() {
        over.clear()
        if (listed) chromecast.send(...listed)
      },
    },
    through !== undefined,
  )
  function late() {
    through?.failed('connection')
    tvs.late()
  }
  const searches = () => !through && (metMotor() || hasApp())
  const offers = () => offer(searches() || tvOpen(link) === true)
  const unsubscribe = link.subscribe(offers)
  offers()
  const rest = connection.watch()
  // A page nobody looks at holds no connection, unless it controls a TV.
  const seen = () => (document.hidden ? link.pause() : link.resume())
  document.addEventListener('visibilitychange', seen)
  async function send(
    title: Sent,
    then: Accepted,
    position?: number,
    picked: Picked = {},
  ) {
    accepted = then
    const going = titleOf(title, position)
    const there = await through?.connect(() => going[0])
    if (closed || there?.is === 'cancelled') return
    if (there?.is === 'failed') return over.refused(there.words)
    tvs.start(...going, { ...picked, which: WHICH_TV })
  }
  return {
    /** `position`: the place to go on from, when who sends knows it better
     * than the server. */
    async send(...sent: [Sent, Accepted, number?]) {
      chromecast.rest()
      if (!searches()) return send(...sent)
      chromecast.look()
      // The network is searched for the closed ones while this is open.
      listed = sent
      tvs.open()
    },
    /** One of the list. */
    pick(picked: Picked) {
      if (!listed || !tvs.isOpen()) return
      const [title, then, position] = listed
      tvs.shut(picked.service !== undefined)
      void send(title, then, position, picked)
    },
    /** The app on this phone takes it to the TV (#4937). */
    async app() {
      if (!listed || !tvs.isOpen()) return
      const [title, , position] = listed
      tvs.shut()
      show({ step: 'wait', words: 'Abrindo o app do Finder…' })
      const left = await leaveToApp({ ...title, ...viewer, shared }, position, {
        going: () => !closed,
        unsaved: () =>
          over.refused(
            'Não foi possível falar com o Finder agora. Tente de novo.',
          ),
        missing: (words) => over.refused(words),
      })
      if (!left) return
      over.clear()
      forgetApp()
      forgetApp = left
    },
    code: (typed: string) => tvs.code(typed),
    answer(id: number) {
      const cast = chromecast.hand()
      if (cast) cast.answer(id)
      else tvs.answer(id)
    },
    cancel() {
      chromecast.hand()?.cancel()
      tvs.shut()
      tvs.cancel()
      through?.gaveUp()
      over.clear()
    },
    /** The page closed. */
    rest() {
      closed = true
      chromecast.rest()
      forgetApp()
      document.removeEventListener('visibilitychange', seen)
      tvs.shut()
      tvs.cancel()
      through?.gaveUp()
      unsubscribe()
      tvs.rest()
      over.clear()
      rest()
    },
  }
}
