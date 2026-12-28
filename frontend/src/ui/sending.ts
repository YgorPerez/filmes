// Assistir na TV (#4023), on a title's page: one connection to the Casa's TVs
// for as long as the page is open. What it asks and says is the app's
// (`watch-on-tv.ts`), with the waits of Ver na TV (`hand-to-tv.ts`).
import { tvOpen } from '@filmes/finder/hand-to-tv'
import { WHICH_TV } from '@filmes/finder/watch-on-tv'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import {
  NOT_INSTALLED,
  overFilm,
  titleOf,
  type Handing,
  type Picked,
  type Shown,
  type Through,
} from './handing'
import { hasApp, metMotor, openApp, tvList } from './tv-list'

/** The title of the page, or an episode of it. */
export type Sent = Pick<Handing, 'film' | 'episode' | 'details'>
/** The TV has the title, and this is the connection that controls it. */
export type Accepted = (connection: BrowserLink) => void

export function sending(
  viewer: Viewer,
  {
    offer,
    show,
  }: { offer: (open: boolean) => void; show: (shown?: Shown) => void },
  /** A Chromecast in the place of the Casa's TVs (#4030). */
  through?: Through,
  /** Of the browser that came in by the Casa. */
  shared?: FilmPlayerProps['shared'],
) {
  const connection = through?.connection ?? browserLink(viewer)
  const { link } = connection
  const over = overFilm(show)
  let accepted: Accepted | undefined
  let closed = false
  let forgetApp = () => {}
  /** The title the list is for. */
  let listed: Parameters<typeof send> | undefined
  const tvs = tvList(
    connection,
    {
      show,
      tell(step) {
        if (step.step === 'refused') return over.refused(step.words)
        if (step.step !== 'accepted') return over.show(step, tvs.late)
        over.clear()
        accepted?.(connection)
      },
      // The page of a title has no Chromecast of its own.
      casts: () => false,
      cast: () => undefined,
    },
    through !== undefined,
  )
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
    const there = await through?.connect()
    if (closed || there?.is === 'cancelled') return
    if (there?.is === 'failed') return over.refused(there.words)
    tvs.start(...titleOf(title, position), { ...picked, which: WHICH_TV })
  }
  return {
    /** `position`: the place to go on from, when who sends knows it better
     * than the server. */
    async send(...sent: [Sent, Accepted, number?]) {
      if (!searches()) return send(...sent)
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
      const { tvInApp } = await import('@filmes/finder/web-player')
      const link = await tvInApp({ ...title, ...viewer, shared }, position)
      if (closed) return
      if (!link)
        return over.refused(
          'Não foi possível falar com o Finder agora. Tente de novo.',
        )
      over.clear()
      forgetApp()
      forgetApp = openApp(link, () => over.refused(NOT_INSTALLED))
    },
    code: (typed: string) => tvs.code(typed),
    answer: (id: number) => tvs.answer(id),
    cancel() {
      tvs.shut()
      tvs.cancel()
      over.clear()
    },
    /** The page closed. */
    rest() {
      closed = true
      forgetApp()
      document.removeEventListener('visibilitychange', seen)
      tvs.shut()
      tvs.cancel()
      unsubscribe()
      tvs.rest()
      over.clear()
      rest()
    },
  }
}
