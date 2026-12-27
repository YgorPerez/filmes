import { PADRAO } from '@filmes/finder/subtitle-appearance'
import type { PlaybackProfile, SubtitleAppearance } from '@filmes/engine'
import { exploreChrome } from '@filmes/finder/explore-chrome'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import { gallerySearch } from '@filmes/finder/filter-query'
import type { TitlePage } from '@filmes/finder/title-page'
import { REASONS } from '@filmes/finder/title-reasons'
import type { SharedHouseholdView } from '#/content/shared-household'
import { SAMPLE_CARDS, SHOW_PAGE } from './title-samples.fixture'

// Bruno's Casa open on a shared screen, for the stories of `/perfis` and
// `/reproducao` (#2799): its three profiles, Iara's under a PIN, and what
// Bruno finds in it.

export const PLAYBACK_PROFILE: PlaybackProfile = {
  theme: 'system',
  audioLanguages: ['original', 'en'],
  onlyAudioLanguages: false,
  onlySubtitleLanguages: false,
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: ['en'],
  autoplay: true,
  autoSkip: false,
  maxResolution: 1080,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleAutosync: true,
  ...(PADRAO as SubtitleAppearance),
  subtitleSize: 'medium',
  subtitleStyle: 'yellow',
}

const profile = (person: string, name: string, color: number) => ({
  person,
  membership: person,
  name,
  locked: person === 'iara',
  avatar: { initial: name[0]!, color },
  playbackProfile: PLAYBACK_PROFILE,
})
const BRUNO = profile('bruno', 'Bruno', 1)
const IARA = profile('iara', 'Iara', 2)

const CASA = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  profiles: [
    BRUNO,
    IARA,
    {
      ...profile('caio', 'Caio', 3),
      child: { age: 9, maxRating: '10' as const },
    },
  ],
  locked: null,
  title: null,
}

/** "Quem está assistindo?": nobody picked yet. */
export const PICKER: SharedHouseholdView = { ...CASA, selected: null }

/** Iara picked, her PIN not in yet. */
export const LOCKED: SharedHouseholdView = {
  ...CASA,
  locked: IARA,
  selected: null,
}

const FILMS = SAMPLE_CARDS.map((card) => ({
  id: card.id,
  title: card.title,
  originalTitle: card.title,
  year: card.year!,
  poster: card.poster ?? '',
  synopsis: 'Uma história contada por quem a viveu.',
  runtimeMinutes: card.runtimeMinutes!,
  genres: ['Drama'],
  imdbRating: card.imdbRating!,
}))

const SHOW = {
  ...FILMS[0]!,
  id: SHOW_PAGE.id,
  title: SHOW_PAGE.title,
  year: SHOW_PAGE.year!,
  kind: 'show' as const,
  poster: '',
  synopsis: SHOW_PAGE.synopsis,
}

const SELECTED = {
  viewers: [BRUNO],
  session: '',
  chooser: 'bruno',
  seasons: [],
  page: undefined,
  shelves: [
    { slug: 'para-voce', title: 'Para você', films: FILMS },
    { slug: 'series', title: 'Séries', films: [SHOW] },
  ],
  home: {
    invite: false,
    unfinished: [
      { ...FILMS[1]!, household: CASA.household, position: 38 * 60_000 },
    ],
  },
  viewerProgress: undefined,
}

/** Bruno's home. */
export const HOME: SharedHouseholdView = { ...CASA, selected: SELECTED }

const browse = (labels: Record<string, string>) =>
  Object.entries(labels).map(([id, label]) => ({ id, label }))

/** What the Catálogo offers Explorar's filters. */
const OPTIONS = {
  genres: browse({
    Drama: 'Drama',
    Comedy: 'Comédia',
    Crime: 'Crime',
    Horror: 'Terror',
  }),
  countries: browse({ Q155: 'Brasil', Q142: 'França' }),
  languages: browse({ Q5146: 'língua portuguesa', Q150: 'língua francesa' }),
  moods: ['leve', 'pra rir', 'tenso'],
  services: [
    { id: 8, name: 'Netflix' },
    { id: 119, name: 'Prime Video' },
  ],
  serviceRow: [
    { id: 8, name: 'Netflix', logo: null },
    { id: 119, name: 'Prime Video', logo: null },
  ],
  awards: browse({ Q102427: 'Oscar de melhor filme' }),
  curatedLists: browse({ Q1204187: 'Criterion' }),
  tags: [{ name: 'vingança', label: null }],
  topRated: { size: 250 },
}

/** Explorar as the server answers the address's filters, with who else is
 * in the Casa to watch with. */
export function explored(
  filters: Record<string, string>,
  answer: { films?: typeof FILMS; total?: number } = {},
): SharedHouseholdView {
  const { grupo, ...own } = filters
  const search = gallerySearch(own)
  const together = grupo ? [BRUNO, IARA] : [BRUNO]
  return {
    ...CASA,
    selected: {
      ...SELECTED,
      viewers: together,
      shelves: [],
      groupShelf: false,
      home: { unfinished: [] },
      page: {
        films: FILMS,
        total: 1284,
        warnings: [],
        next: null,
        groups: discoveryGroups(OPTIONS, [IARA, CASA.profiles[2]!]),
        chrome: exploreChrome(search, OPTIONS, { group: grupo !== undefined }),
        ...answer,
      },
    },
  }
}

const you = {
  reasons: [
    {
      title: REASONS.for.title,
      lines: [
        {
          text: 'Você deu nota a 6 filmes com Rui Tavares: média 8,9, 1,4 acima da sua média.',
        },
        {
          text: '23 pessoas de gosto parecido deram 8,6 em média a este título.',
          source: 'MovieLens',
        },
      ],
    },
  ],
  whyTitle: 'Por que pode ser para você',
  why: [
    { text: 'Dirigido por Helena Prado' },
    { text: 'Você costuma gostar de dramas no litoral' },
  ],
  actions: [{ kind: 'want' }, { kind: 'veto' }],
} as const

const FILM_TITLE: TitlePage = {
  id: SAMPLE_CARDS[0]!.id,
  about: {
    imdbUrl: 'https://www.imdb.com/title/tt9000101/',
    ficha: [
      { label: 'Direção', value: 'Helena Prado' },
      { label: 'Roteiro', value: 'Helena Prado, Ana Ruiz' },
    ],
    cast: [
      { name: 'Rui Tavares', character: 'O faroleiro' },
      { name: 'Ana Ruiz', character: 'Lídia' },
    ],
  },
  watch: {
    link: null,
    checkedOn: '2026-11-18',
    flatrate: [{ id: 8, name: 'Netflix', logo: null }],
    free: [],
    ads: [],
    rent: [{ id: 2, name: 'Apple TV', logo: null }],
    buy: [],
  },
  you: {
    ...you,
    predicted: {
      value: 8.4,
      confidence: 0.72,
      caption: 'Nota prevista para você: 4 de 5 estrelas, com 72% de confiança',
    },
  },
}

/** O Farol de Areia open with Iara beside Bruno, with the player and what
 * the Casa knows of it. */
export const FILM: SharedHouseholdView = {
  ...CASA,
  selected: { ...SELECTED, viewers: [BRUNO, IARA] },
  title: FILM_TITLE,
}

/** Vila Serena open at its seasons, Bruno past the first episode. */
export const SHOW_OPEN: SharedHouseholdView = {
  ...CASA,
  title: {
    id: SHOW.id,
    kind: 'show',
    about: { imdbUrl: 'https://www.imdb.com/title/tt9000701/' },
    you,
  },
  selected: {
    ...SELECTED,
    seasons: [1, 2].map((season) => ({
      number: season,
      episodes: [1, 2, 3].map((number) => ({
        episode: `tt90007${season}${number}`,
        season,
        number,
        code: `T${season}E${number}`,
        title: `Episódio ${number}`,
      })),
    })),
    viewerProgress: { watched: ['tt9000711'], next: 'T1E2' },
  },
}
