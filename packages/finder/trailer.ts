// The hero's trailer (#1953, #2971) where it plays, on the site and the TV:
// YouTube's player, muted, talked to by the messages its own script sends
// (`postMessage`), so no script of YouTube's runs in a page of ours. Apart
// from home.ts, which every home loads: this comes with the trailer.
import { youtubeId } from './youtube.ts'

/** The still stands this long before the trailer is asked for. */
export const TRAILER_STILL_MS = 1500
/** The player starts with its own buttons over the picture, whatever the
 * embed asks: it plays this long unseen, until they are gone. */
export const TRAILER_SETTLE_MS = 4000
/** A player that has not started by then never shows: blocked, offline, or
 * refused by the browser. A slow TV takes some 10 s. */
export const TRAILER_GIVE_UP_MS = 20_000

export const TRAILER_SOUND = {
  on: 'Ligar o som',
  off: 'Desligar o som',
} as const
/** Hers to stop a trailer that plays by itself (WCAG 2.2.2), and to have it
 * back: stopped, the still stands. */
export const TRAILER_PLAY = {
  on: 'Ver trailer',
  off: 'Parar trailer',
} as const

/** The privacy-enhanced embed of the trailer: muted, without controls or
 * related videos, looping, and answering the page it is in. */
export function trailerEmbed(trailer: string | null | undefined) {
  const id = youtubeId(trailer)
  if (!id) return null
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    loop: '1',
    playlist: id,
    playsinline: '1',
    rel: '0',
    disablekb: '1',
    iv_load_policy: '3',
    enablejsapi: '1',
  })
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`
}

const say = (message: object) =>
  JSON.stringify({ ...message, id: 1, channel: 'widget' })
/** An order to the player, as YouTube's own script gives it. */
export const command = (func: string, ...args: (string | number | boolean)[]) =>
  say({ event: 'command', func, args })

/** What makes the player tell its state: sent until its first answer. */
export const TRAILER_HELLO = [
  say({ event: 'listening' }),
  command('addEventListener', 'onError'),
]
/** How often. */
export const TRAILER_HELLO_MS = 250

export const trailerSound = (on: boolean) => command(on ? 'unMute' : 'mute')

/** What the player said, when it changes what the hero shows. */
export function trailerHeard(message: unknown): 'playing' | 'failed' | null {
  if (typeof message !== 'string') return null
  try {
    const said = JSON.parse(message) as {
      event?: string
      info?: { playerState?: number } | null
    } | null
    if (said?.event === 'onError') return 'failed'
    return said?.info?.playerState === 1 ? 'playing' : null
  } catch {
    return null
  }
}

/** The TV's page around the embed, for `TrailerView.kt`: it passes on what
 * the player says of its state, and `sound` turns the sound on and off. */
export function trailerPage(trailer: string | null | undefined) {
  const embed = trailerEmbed(trailer)
  return embed && playerPage(embed, /playerState|onError/)
}

/** A page with the player of `embed` alone in it, for the TV's web view: it
 * passes on what the player says that has `heard` in it, and `tell` gives it
 * an order. */
export const playerPage = (embed: string, heard: RegExp) =>
  `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#000;overflow:hidden}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin" src="${embed.replaceAll('&', '&amp;')}"></iframe><script>
const player = document.querySelector('iframe')
const tell = (message) => player.contentWindow.postMessage(message, 'https://www.youtube-nocookie.com')
const sound = (on) => tell(on ? ${JSON.stringify(trailerSound(true))} : ${JSON.stringify(trailerSound(false))})
const hello = setInterval(() => ${JSON.stringify(TRAILER_HELLO)}.forEach(tell), ${TRAILER_HELLO_MS})
onmessage = ({ data, source }) => {
  if (source !== player.contentWindow) return
  clearInterval(hello)
  if (${heard}.test(data)) Finder.said(String(data))
}
</script>`
