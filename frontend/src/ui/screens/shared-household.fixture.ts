import type { PlaybackProfile } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import type { SharedHouseholdView } from '#/content/shared-household'
import { SAMPLE_CARDS, SHOW_PAGE } from './title-samples.fixture'

// Bruno's Casa open on a shared screen, for the stories of `/perfis` and
// `/reproducao` (#2799): its three profiles, Iara's under a PIN, and what
// Bruno finds in it.

export const PLAYBACK_PROFILE: PlaybackProfile = {
  theme: 'system',
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: ['en'],
  autoplay: true,
  autoSkip: false,
  maxResolution: 1080,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleAutosync: true,
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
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
  profiles: [BRUNO, IARA, profile('caio', 'Caio', 3)],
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

/** Explorar with Bruno, sorted by his Nota prevista. */
export const EXPLORE: SharedHouseholdView = {
  ...CASA,
  selected: {
    ...SELECTED,
    shelves: [],
    groupShelf: false,
    home: { unfinished: [] },
    page: {
      films: FILMS,
      groups: [
        {
          key: 'ordem',
          title: 'Ordem',
          options: [
            { value: 'votos', label: 'Mais votados' },
            { value: 'prevista', label: 'Nota prevista' },
          ],
        },
        {
          key: 'genero',
          title: 'Gênero',
          options: [
            { value: 'Drama', label: 'Drama' },
            { value: 'Comedy', label: 'Comédia' },
          ],
        },
      ],
      total: 1284,
      warnings: [],
      next: null,
      // The phone's and the TV's chips, which this page does not draw.
      chrome: {
        kinds: [],
        highlights: [],
        shelves: [],
        quick: [],
        active: [],
        more: 0,
      },
    },
  },
}

const you = {
  whyTitle: 'Por que pode ser para você',
  why: [{ text: 'Dirigido por Helena Prado', strength: 'forte' }],
  actions: [{ kind: 'want' }, { kind: 'veto' }],
} as const

const FILM_TITLE: TitlePage = {
  id: SAMPLE_CARDS[0]!.id,
  about: {
    imdbUrl: 'https://www.imdb.com/title/tt9000101/',
    ficha: [{ label: 'Direção', value: 'Helena Prado' }],
    cast: [{ name: 'Rui Tavares' }],
  },
  you: {
    ...you,
    predicted: {
      value: 8.4,
      confidence: 0.72,
      caption: 'Nota prevista: 8,4, com 72% de confiança',
    },
  },
}

/** O Farol de Areia open, with the player and what the Casa knows of it. */
export const FILM: SharedHouseholdView = { ...HOME, title: FILM_TITLE }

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
