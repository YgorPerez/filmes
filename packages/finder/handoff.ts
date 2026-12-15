import type { finderClient, Profile } from './client'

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

export function playbackLinks(
  target: Target,
  url: string,
  agent: string,
  page: string,
) {
  if (!/Android/i.test(agent))
    return [{ label: 'Abrir no VLC', href: 'vlc://' + url }]

  const { film, season, episode } = target
  const path = season ? film + '/' + season + '/' + episode : film
  const fallback = new URL(page)
  fallback.hash = 'player'
  const finder =
    fallback.hostname === 'localhost'
      ? 'cloud.temestudo.finder.fixture'
      : 'cloud.temestudo.finder'
  function intent(uri: string, app: string) {
    const scheme = uri.slice(0, uri.indexOf(':'))
    const data = uri.slice(scheme.length + 1)
    const type = scheme === 'finder' ? '' : ';type=video/*'
    return (
      'intent:' +
      data +
      '#Intent;scheme=' +
      scheme +
      type +
      ';package=' +
      app +
      ';S.browser_fallback_url=' +
      encodeURIComponent(fallback.href) +
      ';end'
    )
  }
  const vlc = { label: 'Abrir no VLC', href: intent(url, 'org.videolan.vlc') }
  if (/\b(?:TV|AFT\w*|Silk)\b|SmartTV|GoogleTV|AndroidTV|FireTV/i.test(agent))
    return [vlc]
  return [
    { label: 'Abrir no Finder', href: intent('finder://play/' + path, finder) },
    vlc,
  ]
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
  receive: (target: Target, warm: boolean) => void,
) {
  let initial = true
  const subscription = links.addEventListener('url', ({ url }) => {
    const target = readHandoff(url)
    if (!target) return
    initial = false
    receive(target, true)
  })
  void links.getInitialURL().then((url) => {
    const target = initial && url && readHandoff(url)
    if (target) receive(target, false)
  })
  return () => {
    initial = false
    subscription.remove()
  }
}

// The series client (#1895) returns catalog entries grouped by season.
type CatalogEpisode = {
  season: number
  number: number
  episode: string
  code: string
  title: string
}
type HandoffClient = ReturnType<typeof finderClient> & {
  seasons?(
    person: string,
    show: string,
  ): Promise<readonly { number: number; episodes: readonly CatalogEpisode[] }[]>
}

export async function handoffViewing(
  target: Target,
  household: string,
  { person, playbackProfile }: Profile,
  client: HandoffClient,
) {
  const viewing = {
    film: target.film,
    household,
    attendees: [person],
    films: [],
    playbackProfile,
  }
  if (target.episode === undefined) return viewing
  if (!client.seasons) return null
  const seasons = await client.seasons(person, target.film)
  const matches = seasons
    .filter((s) => s.number === target.season)
    .flatMap((s) => s.episodes)
    .filter((e) => e.season === target.season && e.number === target.episode)
  if (matches.length !== 1 || !/^tt\d{7,10}$/.test(matches[0].episode))
    return null
  return { ...viewing, episode: matches[0] }
}
