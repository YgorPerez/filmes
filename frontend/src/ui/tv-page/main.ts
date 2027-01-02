import { receiver } from '@filmes/finder/receiver'
import { capabilities } from './capabilities'
import type { CastReceiver } from './cast'
import { followKeys } from './keys'
import { liveLink } from './live-link'
import { pairing, screenAwake } from './pairing'
import { videoPlayer } from './player'
import { dressLine, screens, type Screens } from './screens'
import { type Casa, troubleOf, tvSite } from './site'
import { Stage } from './stage'
import { tvStarts } from './starts'
import { tvKind } from './tv-kind'
import { pageMessages } from './words'
import { wait } from './wait'
// Load the player before diagnostics. Otherwise Rolldown extracts the shared
// playback guard and player into a third chunk fetched at startup.
import { expireCodes, forgetTvCodes } from '@filmes/finder/playback-code'
import {
  deviceStorage,
  expireStarts,
  forgetStarts,
} from '@filmes/finder/pending-starts'
import { diagnostics, tvProfile } from './diagnostics'

// The script of `/tv` in a TV's own browser (#4024, `platform/tv-page.ts`).
// It is in a Casa and plays what a phone sends (#4025), or it shows the code
// to get in one.

const site = tvSite()

/** The picture and the subtitles, behind everything the page writes. */
function picture() {
  const media = videoPlayer()
  const cues = document.createElement('div')
  cues.className = 'cues'
  const rows = document.createElement('div')
  rows.append(media.line)
  cues.append(rows)
  document.body.prepend(media.video, cues)
  return media
}

/** The site's word on the Casa, however long the connection takes. */
async function casaNow(show: Screens) {
  for (;;) {
    const casa = await site.casa()
    if (casa === 'out' || !('error' in casa)) return casa
    show.trouble(troubleOf(casa.error))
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
  const detail = diagnostics(casa, site)
  let profileKey = ''
  const starts = tvStarts(site.asking, () => profileKey)
  const leaving = () => starts.left()
  window.addEventListener('pagehide', leaving)
  let dressed: unknown
  function draw() {
    if (!on.busy()) {
      show.waiting(casa, tv.state(), detail.button)
      detail.button.focus()
      return
    }
    detail.close()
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
    reconnected: () => on.report(),
    act: (action) => on.act(action),
  })
  const on = new Stage({
    readMessages,
    receiver: tv,
    say: link.say,
    site,
    player,
    capabilities: () => capabilities(root.dataset['mkv']!),
    kind: tvKind(navigator.userAgent),
    starts,
    openedProfile: (person) => {
      profileKey = tvProfile(casa.household, person)
    },
    changed: draw,
  })
  keys.to(on)
  draw()
  const end = await link.ended
  detail.close()
  window.removeEventListener('pagehide', leaving)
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
    readMessages,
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
    // The Casa took this TV out, so its access sends nothing more.
    await Promise.all([forgetStarts(['tv'], kept), forgetTvCodes()])
    if (confirmed) return show.forgetful()
    confirmed =
      (await pairing(
        site,
        { code: show.pairing, trouble: show.trouble, awake },
        wait,
      )) === 'confirmed'
  }
}

const readMessages = pageMessages(document.getElementById('messages')!)
const awake = screenAwake()
const root = document.getElementById('tv')!
const show = screens(root)
const shown = picture()
const kept = deviceStorage()
expireStarts(kept)
if (kept) expireCodes(kept)
void (root.dataset['cast'] === undefined
  ? browses({ ...shown, show, keys: followKeys(shown.video) })
  : casts(shown, show))
