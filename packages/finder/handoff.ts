import type { Episode, finderClient, Profile } from './client'

type Target = { film: string } & (
  | { season?: never; episode?: never }
  | { season: number; episode: number }
)

export function readHandoff(url: string): Target | null {
  const match =
    /^finder:\/\/play\/(tt\d{7,10})(?:\/([1-9]\d*)\/([1-9]\d*))?$/.exec(url)
  if (!match) return null
  const [, film, season, episode] = match
  if (!season) return { film }
  if (!Number.isSafeInteger(+season) || !Number.isSafeInteger(+episode))
    return null
  return { film, season: +season, episode: +episode }
}

function playPath({ film, season, episode }: Target) {
  return (
    'finder://play/' + (season ? film + '/' + season + '/' + episode : film)
  )
}
/** An Android intent that opens `uri` in `app`, or this page without it. */
function intent(
  uri: string,
  app: string,
  page: string,
  hash = 'player',
  extras = '',
) {
  const fallback = new URL(page)
  fallback.hash = hash
  const scheme = uri.slice(0, uri.indexOf(':'))
  const data = uri.slice(scheme.length + 1)
  const type = scheme === 'finder' ? '' : ';type=video/*'
  return (
    'intent:' +
    data +
    '#Intent;scheme=' +
    scheme +
    type +
    (app ? ';package=' + app : '') +
    extras +
    ';S.browser_fallback_url=' +
    encodeURIComponent(fallback.href) +
    ';end'
  )
}
const finderApp = (page: string) =>
  new URL(page).hostname === 'localhost'
    ? 'cloud.temestudo.finder.fixture'
    : 'cloud.temestudo.finder'

export function guestIntent(page: string) {
  const url = new URL(page)
  return intent(
    'finder:/' + url.pathname + url.search,
    finderApp(page),
    page,
    '',
  )
}

export type PlaybackResume = {
  position: number
  subtitleUrl?: string
  subtitles?: string | null
}

function parsed(url: string, page?: string) {
  try {
    return new URL(url, page)
  } catch {
    return null
  }
}

function vlcExtras(
  { position, subtitleUrl, subtitles }: PlaybackResume,
  page: string,
) {
  let extras =
    Number.isSafeInteger(position) && position > 0
      ? ';l.position=' + position
      : ''
  if (subtitleUrl && subtitles !== null) {
    const url = parsed(subtitleUrl, page)
    if (
      url &&
      url.origin === new URL(page).origin &&
      /^\/api\/legendas\/[a-f0-9]{32}\.vtt$/.test(url.pathname)
    )
      extras +=
        ';S.subtitles_location=' + encodeURIComponent(url.origin + url.pathname)
  }
  return extras
}

export function playbackLinks(
  target: Target,
  url: string,
  agent = navigator.userAgent,
  page = location.href,
  resume?: PlaybackResume,
) {
  const media = parsed(url)
  if (
    !media ||
    !/^https?:\/\/[^#]+$/i.test(url) ||
    media.username ||
    media.password
  )
    return []
  if (!/Android/i.test(agent))
    return [{ label: 'Abrir no VLC', href: 'vlc://' + url }]
  const vlc = {
    label: 'Abrir no VLC',
    href: intent(
      url,
      'org.videolan.vlc',
      page,
      'player',
      resume && vlcExtras(resume, page),
    ),
  }
  if (/\b(?:TV|AFT\w*|Silk)\b|SmartTV|GoogleTV|AndroidTV|FireTV/i.test(agent))
    return [vlc]
  return [
    {
      label: 'Abrir no Finder',
      href: intent(playPath(target), finderApp(page), page),
    },
    vlc,
  ]
}

/** "Abrir no app": the Finder app plays the title from a torrent. Android
 * opens it by an intent; elsewhere the `finder:` link reaches the app that
 * registered it. */
export function appLink(
  target: Target,
  agent = navigator.userAgent,
  page = location.href,
) {
  const uri = playPath(target)
  return {
    label: 'Abrir no app',
    href: /Android/i.test(agent) ? intent(uri, finderApp(page), page) : uri,
  }
}

/** Back to the Finder app after the browser connected the phone (#2099):
 * the app, on top again, sees the approval itself. Only Android has the
 * app. */
export function pairedPhoneLink(
  agent = navigator.userAgent,
  page = location.href,
) {
  if (!/Android/i.test(agent)) return null
  // This is only a wake-up signal. Android can resolve the installed build
  // (including debug). The app still proves pairing to the server.
  return intent('finder://conectado', '', page, 'voltar-ao-finder')
}

export function returnToPhone(href: string, browser: Window = window) {
  if (browser.location.hash === '#voltar-ao-finder') return
  // Mark this history entry before leaving, even if the launch is blocked.
  browser.history.replaceState(browser.history.state, '', '#voltar-ao-finder')
  browser.location.assign(href)
}

export function playbackTarget({
  film,
  episode,
}: {
  film: string
  episode?: { season: number; episode: number; code: string }
}): Target {
  return episode
    ? { film, season: episode.season, episode: episode.episode }
    : { film }
}

export function listenHandoff(
  links: {
    getInitialURL(): Promise<string | null>
    addEventListener(
      event: 'url',
      handler: (event: { url: string }) => void,
    ): { remove(): void }
  },
  receive: (target: Target | null) => void,
) {
  let initial = true
  const subscription = links.addEventListener('url', ({ url }) => {
    const target = readHandoff(url)
    if (!target) return
    initial = false
    receive(target)
  })
  function ready(url: string | null) {
    if (initial) receive(url ? readHandoff(url) : null)
  }
  void links.getInitialURL().then(ready, () => ready(null))
  return () => {
    initial = false
    subscription.remove()
  }
}

export function playbackChooser(
  attendees: readonly string[],
  chooser: Profile,
  primary: Profile,
) {
  return attendees.includes(chooser.person) ? chooser : primary
}

export function viewingSelection(
  viewers: readonly Profile[],
  chooser: Profile,
  episode?: Episode,
  attendees = viewers.map((viewer) => viewer.person),
) {
  const selected = playbackChooser(attendees, chooser, viewers[0])
  return {
    attendees,
    chooser: selected.person,
    playbackProfile: selected.playbackProfile,
    ...(episode && { episode }),
  }
}

export async function handoffViewing(
  target: Target,
  household: string,
  viewers: readonly Profile[],
  client: ReturnType<typeof finderClient>,
  chooser = viewers[0],
) {
  const viewing = {
    film: target.film,
    household,
    films: [],
    ...viewingSelection(viewers, chooser),
  }
  if (target.episode === undefined) return viewing
  const seasons = await client.seasons(viewing.chooser, target.film)
  const episode = seasons
    .find((season) => season.number === target.season)
    ?.episodes.find((entry) => entry.number === target.episode)
  if (!episode || !/^tt\d{7,10}$/.test(episode.episode)) return null
  return { ...viewing, episode }
}

/** Resolve a browser handoff only after the live account and the Casa agree. */
export async function launchPhoneViewing(
  client: ReturnType<typeof finderClient>,
  account: Parameters<typeof client.startPhone>[0],
  paired?: Parameters<typeof client.startPhone>[1],
  target?: Target | null,
) {
  const screen = await client.startPhone(account, paired)
  const start = screen.kind === 'profiles' && 'start' in screen && screen.start
  const viewing =
    target && start && screen.kind === 'profiles'
      ? await handoffViewing(
          target,
          screen.household,
          start.viewers,
          client,
          start.chooser,
        )
      : undefined
  return { screen, viewing }
}
