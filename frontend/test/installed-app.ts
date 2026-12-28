// What the app installed before the anime launch (#4225) reads of the site's
// answers. It stays on the phones and the TVs until its next APK, so these are
// copies of its readers as `master` had them, and no change of today's app
// reaches them. A reader goes when no installed app has it any more.

type Action = { kind: string; id?: string; text?: string }

const LABELS: Record<string, string> = {
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  veto: 'Nunca mais',
}
const FIELDS: Record<string, object> = {
  want: { acao: 'quero-ver' },
  unwant: { acao: 'tirar-da-lista' },
  veto: { acao: 'vetar' },
}

/** `actionLabel` of `title-page.ts` and `titleAction` of `client.ts`: a kind
 * they do not know is a button without words, which asks for nothing. */
export const actionButton = (action: Action) =>
  action.kind === 'unveto'
    ? {
        label: `Tirar o Veto “${action.text}”`,
        fields: { acao: 'remover-veto', id: action.id },
      }
    : { label: LABELS[action.kind], fields: FIELDS[action.kind] }

type ListedEpisode = {
  episode: string
  season: number
  number: number
  code: string
  title: string
}

/** `downloadEpisodes` of `client.ts`: the name a download keeps. */
export const downloadTitle = (
  show: string,
  { code, title }: Pick<ListedEpisode, 'code' | 'title'>,
) => [show, code, title].join(' · ')

/** `seasons` of `client.ts`, before anything it lists is drawn or played. */
export function listedEpisodes(answer: {
  show: string
  episodes: ListedEpisode[]
}) {
  const ordinals = new Map<string, ListedEpisode | null>()
  for (const item of answer.episodes) {
    const key = item.season + '/' + item.number
    const previous = ordinals.get(key)
    if (previous === undefined) ordinals.set(key, item)
    else if (previous?.episode !== item.episode) ordinals.set(key, null)
  }
  return [...ordinals.values()].filter((item) => item !== null)
}

type Card = { id: string; title: string; poster?: string }
type Shelf = { slug?: string; title: string; films: Card[] }

/** The rows of `home.ts` whose cards say all they are for. */
const ROWS = [
  'para-voce',
  'da-sua-lista',
  'lancamentos',
  'estreias',
  'aposta',
  'series',
]

/** `homeRows` of `home.ts`: a row it does not know stands among the moods. */
export const homeRows = (shelves: readonly Shelf[]) =>
  shelves
    .filter((shelf) => shelf.films.length > 0)
    .map((shelf) => ({
      ...shelf,
      place: ROWS.includes(shelf.slug ?? '') ? shelf.slug! : 'mood',
    }))

type Segment = { start?: number; end?: number }
type Markers = Partial<Record<string, Segment>>

/** `EpisodeMarkers` of `SkipMarkers.kt`: the top level alone. */
export function skipMarkers(markers: Markers | undefined) {
  const segments = new Map<string, [start: number, end: number]>()
  for (const kind of ['recap', 'intro', 'credits']) {
    const { start = -1, end = -1 } = markers?.[kind] ?? {}
    if (start >= 0 && end > start) segments.set(kind, [start, end])
  }
  const skips = [
    ['recap', 'Pular resumo'],
    ['intro', 'Pular abertura'],
  ] as const
  return {
    skipAt: (time: number) =>
      skips.find(([kind]) => {
        const segment = segments.get(kind)
        return segment && time >= segment[0] && time < segment[1] - 0.5
      })?.[1],
    inCredits: (time: number) => time >= (segments.get('credits')?.[0] ?? NaN),
  }
}

type NextEpisode = { episode: string; code: string; title: string }

/** `FinderRequests.kt` and `ViewingActivity.kt`: each `getString` here throws
 * there, and the film does not start. */
export function preparedSource(source: {
  url?: unknown
  nextEpisode?: Partial<NextEpisode> | null
}) {
  const text = (value: unknown, field: string) => {
    if (typeof value !== 'string') throw new Error('no ' + field)
    return value
  }
  const next = source.nextEpisode
  return {
    url: text(source.url, 'url'),
    next: next && {
      episode: text(next.episode, 'episode'),
      code: text(next.code, 'code'),
      title: text(next.title, 'title'),
    },
  }
}
