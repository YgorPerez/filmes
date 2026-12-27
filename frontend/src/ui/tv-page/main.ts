import { receiver } from '@filmes/finder/receiver'
import { capabilities } from './capabilities'
import type { CastReceiver } from './cast'
import { followKeys } from './keys'
import { liveLink } from './live-link'
import { pairing } from './pairing'
import { VideoPlayer } from './player'
import { dressLine, screens, type Screens } from './screens'
import { type Casa, tvSite } from './site'
import { Stage } from './stage'
import { tvKind } from './tv-kind'
import { wait } from './wait'

// The script of `/tv` in a TV's own browser (#4024, `platform/tv-page.ts`).
// It is in a Casa and plays what a phone sends (#4025), or it shows the code
// to get in one.

const site = tvSite()

/** The picture and the subtitles, behind everything the page writes. */
function picture() {
  const video = document.createElement('video')
  video.preload = 'auto'
  const line = document.createElement('span')
  const cues = document.createElement('div')
  cues.className = 'cues'
  const rows = document.createElement('div')
  rows.append(line)
  cues.append(rows)
  document.body.insertBefore(cues, document.body.firstChild)
  document.body.insertBefore(video, cues)
  return { video, line, player: new VideoPlayer(video, line) }
}

/** The site's word on the Casa, however long the connection takes. */
async function casaNow(show: Screens) {
  for (;;) {
    const casa = await site.casa()
    if (casa) return casa
    show.trouble('offline')
    await wait(5000)
  }
}

type Page = ReturnType<typeof picture> & {
  show: Screens
  keys: ReturnType<typeof followKeys>
}

/** Plays what is sent until the TV leaves the Casa, or another tab takes it. */
async function live(casa: Casa, { show, keys, line, player }: Page) {
  const tv = receiver(casa.household)
  let dressed: unknown
  function draw() {
    if (!on.busy()) return show.waiting(casa, tv.state())
    keys.guard()
    const profile = on.profile()
    if (profile && profile !== dressed) {
      dressed = profile
      dressLine(line, profile.playbackProfile)
    }
    show.stage(on.shown())
  }
  const link = liveLink({
    connect: () =>
      new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo'),
    receiver: tv,
    stillIn: async () => (await site.casa()) !== 'out',
    changed: draw,
    act: (action) => on.act(action),
  })
  const on = new Stage({
    receiver: tv,
    say: link.say,
    site,
    player,
    capabilities,
    kind: tvKind(navigator.userAgent),
    changed: draw,
  })
  keys.to(on)
  draw()
  const end = await link.ended
  void on.close()
  keys.to(undefined)
  if (end === 'taken') await show.taken()
}

/** The receiver of a Chromecast (#4029), on the same page. */
async function casts(
  { video, line, player }: ReturnType<typeof picture>,
  show: Screens,
) {
  // By this Google's script knows it, and it has to be there before it starts.
  video.className = 'castMediaElement'
  const { castTv } = await import('./cast')
  const { cast } = window as unknown as {
    cast: {
      framework: { CastReceiverContext: { getInstance: () => CastReceiver } }
    }
  }
  castTv({
    context: cast.framework.CastReceiverContext.getInstance(),
    player,
    show,
    dress: ({ playbackProfile }) => dressLine(line, playbackProfile),
  })
}

/** The page of a TV's browser, in a Casa or on its way to one. */
async function browses(page: Page) {
  const { show } = page
  let confirmed = false
  for (;;) {
    const casa = await casaNow(show)
    if (casa !== 'out') {
      confirmed = false
      await live(casa, page)
      continue
    }
    if (confirmed) return show.forgetful()
    confirmed =
      (await pairing(
        site,
        { code: show.pairing, trouble: show.trouble },
        wait,
      )) === 'confirmed'
  }
}

const root = document.getElementById('tv')!
const show = screens(root, root.dataset['site'] ?? location.host)
const shown = picture()
void (root.dataset['cast'] === undefined
  ? browses({ ...shown, show, keys: followKeys(shown.video) })
  : casts(shown, show))
