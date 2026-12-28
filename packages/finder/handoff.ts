import { reportFailure } from './failure-report.ts'
import type { Episode, finderClient, Profile } from './client'
import { titleLine } from './title-card.ts'
import type { Film } from './screens'
import { HOUSEHOLD_LINK_PATH } from './app-links.ts'
import { withAudioFirst } from './language-lists.ts'
import type { TvTitle } from './live.ts'

/** A title to open; `handoff`, a Continuar no app (#2571), only names the
 * place the server holds for 30 minutes: never a media link or a credential. */
type Target = {
  film: string
  handoff?: string
  /** For a TV (#4937), and only with a handoff: another site has none to
   * give, so it can start nothing there. */
  tv?: true
} & ({ season?: never; episode?: never } | { season: number; episode: number })

export function readHandoff(url: string): Target | null {
  const match =
    /^finder:\/\/play\/(tt\d{7,10})(?:\/([1-9]\d*)\/([1-9]\d*))?(?:\?continuar=([\w-]{32})(&tv)?)?$/.exec(
      url,
    )
  if (!match) return null
  const [, film, season, episode, handoff, tv] = match
  const place = {
    film,
    ...(handoff && { handoff }),
    ...(tv && { tv: true as const }),
  }
  if (!season) return place
  if (!Number.isSafeInteger(+season) || !Number.isSafeInteger(+episode))
    return null
  return { ...place, season: +season, episode: +episode }
}

function playPath({ film, season, episode, handoff, tv }: Target) {
  return (
    'finder://play/' +
    (season ? film + '/' + season + '/' + episode : film) +
    (handoff ? '?continuar=' + handoff + (tv ? '&tv' : '') : '')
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

/** The same for a TV (#4937): the app takes the place and hands it to the TV
 * she uses. Without the app, the page hears `NO_APP` in its address. */
export const NO_APP = 'sem-o-app'
export const tvLinkInApp = (
  target: Target,
  handoff: string,
  page = location.href,
) =>
  intent(
    playPath({ ...target, handoff, tv: true }),
    finderApp(page),
    page,
    NO_APP,
  )

/** What the browser sends for a Continuar no app: the title and where it
 * stopped. The subtitle file and the media link stay in the browser. */
export function continuationPlace(resume: PlaybackResume) {
  const { position, paused = false, audio, subtitles = null } = resume
  return { position, paused, subtitles, ...(audio && { audio }) }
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

/** A link to another player: the Finder app, which plays the title, or VLC,
 * which gets the file itself. */
export type PlayerLink = { kind: 'app' | 'vlc'; label: string; href: string }

export function playbackLinks(
  target: Target,
  url: string,
  agent = navigator.userAgent,
  page = location.href,
  resume?: PlaybackResume,
): PlayerLink[] {
  const media = parsed(url)
  if (
    !media ||
    !/^https?:\/\/[^#]+$/i.test(url) ||
    media.username ||
    media.password
  )
    return []
  if (!/Android/i.test(agent))
    return [{ kind: 'vlc', label: 'Abrir no VLC', href: 'vlc://' + url }]
  const vlc: PlayerLink = {
    kind: 'vlc',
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
): PlayerLink[] {
  if (!/Android/i.test(agent) || TELEVISION.test(agent)) return []
  return [
    {
      kind: 'app',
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
): PlayerLink {
  const uri = playPath(target)
  return {
    kind: 'app',
    label: 'Abrir no app',
    href: /Android/i.test(agent) ? intent(uri, finderApp(page), page) : uri,
  }
}

/** "Abrir no Finder" on the page of a Link da Casa (#3206): the app on this
 * Android phone, with the key of the link; without the app, the page again.
 * Null where there is no app to open. */
export function householdIntent(
  key: string,
  agent = navigator.userAgent,
  page = location.href,
) {
  if (!/Android/i.test(agent) || TELEVISION.test(agent)) return null
  const uri = `finder:/${HOUSEHOLD_LINK_PATH}?chave=${encodeURIComponent(key)}`
  return intent(uri, finderApp(page), page, key)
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

/** Who watches, and what. `startOver` (#3965) opens it at 0: the player goes
 * there over the saved place, which stays until the film plays. */
export function viewingSelection(
  viewers: readonly Profile[],
  chooser: Profile,
  episode?: Episode,
  attendees = viewers.map((viewer) => viewer.person),
  profiles: readonly Profile[] = viewers,
  startOver = false,
) {
  const selected = playbackChooser(attendees, chooser, viewers[0])
  return {
    attendees,
    chooser: selected.person,
    ...([...viewers, ...profiles].some(
      (p) => p.child && attendees.includes(p.person),
    ) && {
      noConversation: true,
    }),
    playbackProfile: selected.playbackProfile,
    ...(episode && { episode }),
    ...(startOver && { resume: { position: 0, paused: false } }),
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
        ...(audio && withAudioFirst(profile, audio)),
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
  const selection = viewingSelection(viewers, chooser)
  const mode = selection.playbackProfile?.animeAudio
  const page =
    mode === 'dubbed' || mode === 'subtitled'
      ? await client
          .title(selection.chooser, target.film)
          .catch((error: unknown) => {
            reportFailure(
              {
                operation: 'action',
                error,
                steps: [{ step: 'anime_title', ago: 0 }],
              },
              [selection.chooser],
            )
            return undefined
          })
      : undefined
  const viewing = {
    ...(page?.anime && {
      details: {
        id: target.film,
        anime: true,
        title:
          page.title &&
          titleLine({
            title: page.title,
            secondTitle: page.header?.secondTitle,
          }),
      },
    }),
    film: target.film,
    household,
    films: [],
    ...selection,
  }
  if (target.episode === undefined) return viewing
  const find = (seasons: Awaited<ReturnType<typeof client.seasons>>) =>
    seasons
      .find((season) => season.number === target.season)
      ?.episodes.find((entry) => entry.number === target.episode)
  // A season to come is out of the list and found by its number (#4950).
  const episode =
    find(await client.seasons(viewing.attendees, target.film)) ??
    find(await client.seasons(viewing.attendees, target.film, target.season))
  if (!episode || !/^tt\d{7,10}$/.test(episode.episode)) return null
  return { ...viewing, episode }
}

/** Ver aqui (#3767): what the TV plays, at its place, for the one whose phone
 * this is and nobody else who watches there. `fromTv`: the TV has the place
 * until the picture is here. */
export async function viewingFromTv(
  { position, ...title }: TvTitle,
  household: string,
  viewer: Profile,
  client: ReturnType<typeof finderClient>,
) {
  const viewing = await handoffViewing(title, household, [viewer], client)
  return (
    viewing && {
      ...viewing,
      resume: { position, paused: false },
      fromTv: title,
    }
  )
}

/** A viewing as a TV takes it. At its very start the browser knew no place, and
 * the TV starts from the server's. */
export function tvTitle({
  film,
  episode,
  resume,
}: {
  film: string
  episode?: Episode
  resume?: { position: number }
}): { title: TvTitle; code?: string } {
  const at = resume?.position ? { position: resume.position } : {}
  if (!episode) return { title: { film, ...at } }
  const { episode: episodeId, season, number, code } = episode
  return { title: { film, episodeId, season, episode: number, ...at }, code }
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
  // Another profile's, or behind her PIN: who is watching is asked, and the
  // link waits for the answer.
  if (opened?.keep && screen.kind === 'profiles' && 'start' in screen)
    screen.start = undefined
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
  /** It is for a TV, and plays nothing here. */
  tv?: true
}> {
  const viewing = await handoffViewing(
    target,
    household,
    viewers,
    client,
    chooser,
  )
  if (!viewing || !target.handoff) return { viewing }
  const taken = await continuedViewing(viewing, target.handoff, client)
  if (!target.tv) return taken
  // Expired, it still opens the title here; on a TV it starts nothing.
  const { viewing: held, ...said } = taken
  return { viewing: held && 'resume' in held ? held : null, ...said, tv: true }
}

/** What a link opens for the profile she chose. The page that asked may be read
 * again, by a newer shelf or the connection coming back: the server gives the
 * browser's place once, so a later read has the first answer, and `show` runs
 * once. A read that failed is asked again. */
export function openedOnce<T>(
  read: () => Promise<T>,
  show: (opened: T) => void,
) {
  let opened: Promise<T> | undefined
  let shown = false
  return async (isCurrent: () => boolean) => {
    opened ??= read()
    const answer = await opened.catch((error: unknown) => {
      opened = undefined
      throw error
    })
    if (isCurrent() && !shown) {
      shown = true
      show(answer)
    }
    return answer
  }
}

export function playbackDetails({
  anime,
  id,
  title,
  secondTitle,
  year,
  synopsis,
  genres,
  runtimeMinutes,
  imdbRating,
  backdrop,
  logo,
}: Film) {
  return {
    ...(anime && { anime }),
    id,
    title: titleLine({ title, secondTitle }),
    year,
    synopsis,
    genres,
    runtimeMinutes,
    imdbRating,
    backdrop,
    logo,
  }
}
