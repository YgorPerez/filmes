import type { Episode, finderClient, Profile } from './client'

/** A title to open; `handoff`, a Continuar no app (#2571), only names the
 * place the server holds for 30 minutes: never a media link or a credential. */
type Target = { film: string; handoff?: string } & (
  | { season?: never; episode?: never }
  | { season: number; episode: number }
)

export function readHandoff(url: string): Target | null {
  const match =
    /^finder:\/\/play\/(tt\d{7,10})(?:\/([1-9]\d*)\/([1-9]\d*))?(?:\?continuar=([\w-]{32}))?$/.exec(
      url,
    )
  if (!match) return null
  const [, film, season, episode, handoff] = match
  const place = handoff ? { film, handoff } : { film }
  if (!season) return place
  if (!Number.isSafeInteger(+season) || !Number.isSafeInteger(+episode))
    return null
  return { ...place, season: +season, episode: +episode }
}

function playPath({ film, season, episode, handoff }: Target) {
  return (
    'finder://play/' +
    (season ? film + '/' + season + '/' + episode : film) +
    (handoff ? '?continuar=' + handoff : '')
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
  /** Paused when the browser stopped (#2571); absent counts as playing. */
  paused?: boolean
  /** The audio she chose in the player, not a fallback it fell back to. */
  audio?: string
}

/** Continuar no app (#2571): the Finder app on this phone, at the place the
 * server holds under [handoff]. */
export function continuationLink(
  target: Target,
  handoff: string,
  page = location.href,
) {
  return intent(playPath({ ...target, handoff }), finderApp(page), page)
}

/** What the browser sends for a Continuar no app: the title and where it
 * stopped. The subtitle file and the media link stay in the browser. */
export function continuationPlace(resume: PlaybackResume) {
  const { position, paused = false, audio, subtitles = null } = resume
  return { position, paused, subtitles, ...(audio && { audio }) }
}

type HeldPlace = ReturnType<typeof continuationPlace>
type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const heldKey = ({ film, season, episode }: Target) =>
  'finder.continuar.' + film + (season ? '/' + season + '/' + episode : '')

/** The browser keeps the Continuar no app it asked for (#2577), so that on
 * return to Brave, after installing the app or a restart, one more tap opens
 * the same place; the place stays to ask for a new one once it expires. */
export function holdContinuation(
  storage: BrowserStorage | undefined,
  target: Target,
  held: { handoff: string; expiresAt: string; place: HeldPlace },
) {
  try {
    storage?.setItem(heldKey(target), JSON.stringify(held))
  } catch {
    /* Private mode: the tap still opened the app. */
  }
}

export function forgetContinuation(
  storage: BrowserStorage | undefined,
  target: Target,
) {
  try {
    storage?.removeItem(heldKey(target))
  } catch {
    /* Nothing kept. */
  }
}

function readHeld(kept: string) {
  const { handoff, expiresAt, place } = JSON.parse(kept) as Record<
    string,
    unknown
  >
  const until = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN
  if (
    typeof handoff !== 'string' ||
    !/^[\w-]{32}$/.test(handoff) ||
    !Number.isFinite(until) ||
    !place ||
    typeof place !== 'object'
  )
    return null
  const { position, paused, subtitles, audio } = place as Record<
    string,
    unknown
  >
  if (
    typeof position !== 'number' ||
    typeof paused !== 'boolean' ||
    (subtitles !== null && typeof subtitles !== 'string') ||
    (audio !== undefined && typeof audio !== 'string')
  )
    return null
  return {
    handoff,
    until,
    place: continuationPlace({ position, paused, subtitles, audio }),
  }
}

/** The continuation this browser holds for [target]: its link while the
 * server still holds the place, else only the place, for a new request. */
export function heldContinuation(
  storage: BrowserStorage | undefined,
  target: Target,
  now = Date.now(),
  page = location.href,
): { place: HeldPlace; link?: string } | null {
  try {
    const kept = storage?.getItem(heldKey(target))
    const held = kept ? readHeld(kept) : null
    if (!held) return null
    return held.until > now
      ? {
          place: held.place,
          link: continuationLink(target, held.handoff, page),
        }
      : { place: held.place }
  } catch {
    return null
  }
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
  return [...finderLinks(target, agent, page), vlc]
}

const TELEVISION = /\b(?:TV|AFT\w*|Silk)\b|SmartTV|GoogleTV|AndroidTV|FireTV/i

/** Abrir no Finder: only an Android phone has the app, whose engine plays
 * what this browser cannot. A TV's browser has no Finder app to open. */
export function finderLinks(
  target: Target,
  agent = navigator.userAgent,
  page = location.href,
) {
  if (!/Android/i.test(agent) || TELEVISION.test(agent)) return []
  return [
    {
      label: 'Abrir no Finder',
      href: intent(playPath(target), finderApp(page), page),
    },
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

/** How long the server holds a Continuar no app (#2571). */
const CONTINUATION_MS = 30 * 60_000

/** A Continuar no app the phone app received and has not opened yet (#2577):
 * it survives installation, pairing in the browser and Android ending the
 * process, for the 30 minutes the server holds the place. It keeps only the
 * `finder://` link, which names no media and no credential. */
export function pendingLinks(
  store: {
    read(): Promise<string | null>
    write(value: string | null): Promise<void>
  },
  now = Date.now,
) {
  const write = (value: string | null) => store.write(value).catch(() => {})
  return {
    /** The latest link replaces the held one; a plain link holds nothing. */
    keep: (target: Target) =>
      write(
        target.handoff
          ? JSON.stringify({
              link: playPath(target),
              until: now() + CONTINUATION_MS,
            })
          : null,
      ),
    async recall(): Promise<Target | null> {
      const kept = await store.read().catch(() => null)
      if (!kept) return null
      try {
        const { link, until } = JSON.parse(kept) as Record<string, unknown>
        const target = typeof link === 'string' ? readHandoff(link) : null
        if (target?.handoff && typeof until === 'number' && until > now())
          return target
      } catch {
        /* Unreadable: forgotten below. */
      }
      await write(null)
      return null
    },
    spend: () => write(null),
  }
}

export function listenHandoff(
  links: {
    getInitialURL(): Promise<string | null | undefined>
    addEventListener(
      event: 'url',
      handler: (event: { url: string }) => void,
    ): { remove(): void }
  },
  receive: (target: Target | null) => void,
  pending?: ReturnType<typeof pendingLinks>,
) {
  let initial = true
  const subscription = links.addEventListener('url', ({ url }) => {
    const target = readHandoff(url)
    if (!target) return
    initial = false
    void pending?.keep(target)
    receive(target)
  })
  function ready(url: string | null | undefined) {
    if (!initial) return
    const target = url ? readHandoff(url) : null
    if (target) void pending?.keep(target)
    if (target || !pending) return receive(target)
    // A plain launch: the continuation she had not opened yet, if any.
    void pending.recall().then((held) => {
      if (initial) receive(held)
    })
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

const REFUSALS: Readonly<Record<string, string>> = {
  expired:
    'Esta continuação expirou. No navegador, toque em Abrir no Finder de novo.',
  other_profile:
    'Esta continuação é de outro perfil. Escolha o perfil que estava assistindo.',
  other_household: 'Esta continuação é de outra Casa.',
  revoked: 'Este perfil não pode mais continuar este título.',
  locked: 'Desbloqueie o perfil para continuar.',
  busy: 'Esta continuação já está abrindo em outro aparelho.',
}

/** The viewing with her place restored in the app's player: the audio she
 * chose, the position, the pause and the Subtitle choice, off included. A
 * continuation that expired still opens the title, from its saved position;
 * any other refusal opens nothing and says why. */
export async function continuedViewing<
  V extends { playbackProfile: Profile['playbackProfile']; chooser: string },
>(viewing: V, handoff: string, client: ReturnType<typeof finderClient>) {
  const taken = await client
    .takeHandoff(viewing.chooser, handoff)
    .catch(() => ({
      refused: 'offline',
    }))
  if ('refused' in taken)
    return {
      viewing: taken.refused === 'expired' ? viewing : null,
      // The right profile, or its PIN, can still take it.
      keep: taken.refused === 'other_profile' || taken.refused === 'locked',
      notice:
        REFUSALS[taken.refused] ??
        'Não foi possível continuar agora. Tente de novo no navegador.',
    }
  const { audio, position, paused, subtitles } = taken
  const profile = viewing.playbackProfile
  return {
    viewing: {
      ...viewing,
      playbackProfile: {
        ...profile,
        ...(audio && { preferredAudioLanguage: audio }),
        ...(subtitles !== null && { subtitleLanguage: subtitles }),
      },
      resume: { position, paused, subtitlesOff: subtitles === null },
    },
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
  const opened =
    target && start && screen.kind === 'profiles'
      ? await targetViewing(
          target,
          screen.household,
          start.viewers,
          client,
          start.chooser,
        )
      : undefined
  return { screen, viewing: opened?.viewing, opened }
}

/** The title a link opens for the confirmed profile, at the browser's place
 * when the link carries a Continuar no app. */
export async function targetViewing(
  target: Target,
  household: string,
  viewers: readonly Profile[],
  client: ReturnType<typeof finderClient>,
  chooser = viewers[0],
): Promise<{
  viewing: Awaited<ReturnType<typeof handoffViewing>>
  notice?: string
  keep?: boolean
}> {
  const viewing = await handoffViewing(
    target,
    household,
    viewers,
    client,
    chooser,
  )
  if (!viewing || !target.handoff) return { viewing }
  return continuedViewing(viewing, target.handoff, client)
}
