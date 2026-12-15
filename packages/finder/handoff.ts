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
  return [
    { label: 'Abrir no Finder', href: intent('finder://play/' + path, finder) },
    { label: 'Abrir no VLC', href: intent(url, 'org.videolan.vlc') },
  ]
}
