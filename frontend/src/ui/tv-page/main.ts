import { receiver } from '@filmes/finder/receiver'
import { liveLink } from './live-link'
import { pairing } from './pairing'
import { screens } from './screens'
import { type Casa, tvSite } from './site'

// The script of `/tv` in a TV's own browser (#4024, `platform/tv-page.ts`).
// It is in a Casa and waits for a title, or it shows the code to get in one.

const root = document.getElementById('tv')!
const show = screens(root, root.dataset['site'] ?? location.host)
const site = tvSite()
const wait = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms)
  })

/** The site's word on the Casa, however long the connection takes. */
async function casaNow() {
  for (;;) {
    const casa = await site.casa()
    if (casa) return casa
    show.trouble('offline')
    await wait(5000)
  }
}

/** Waits for titles until the TV leaves the Casa, or another tab takes it. */
async function live(casa: Casa) {
  const tv = receiver(casa.household)
  const draw = () => show.waiting(casa, tv.state())
  draw()
  const end = await liveLink({
    connect: () =>
      new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo'),
    receiver: tv,
    stillIn: async () => (await site.casa()) !== 'out',
    changed: draw,
  })
  if (end === 'taken') await show.taken()
}

async function run() {
  let confirmed = false
  for (;;) {
    const casa = await casaNow()
    if (casa !== 'out') {
      confirmed = false
      await live(casa)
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
void run()
