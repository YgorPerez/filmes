import type { PersonExportScreen } from '../imports'
import type { ClaimKeeper } from '../login'
import type { PeopleList, PersonImportsScreen, PersonScreen } from '../people'

// The Pessoas the people's screen stories (#2723) show: what the engine reads
// of the fixture (`tests/fixture/`) as Bruno, the Dono, sees it.

type Props<C extends (props: never) => unknown> = Parameters<C>[0]

export const PEOPLE: Props<typeof PeopleList>['people'] = [
  {
    person: 'bruno',
    name: 'Bruno',
    aliases: ['eu'],
    owner: true,
    ratings: 11,
    vetoes: 0,
  },
  {
    person: 'iara',
    name: 'Iara',
    aliases: [],
    owner: false,
    ratings: 2,
    vetoes: 0,
  },
  {
    person: 'quim',
    name: 'Quim',
    aliases: [],
    owner: false,
    ratings: 4,
    vetoes: 0,
  },
  {
    person: 'rosa',
    name: 'Rosa',
    aliases: [],
    owner: false,
    ratings: 6,
    vetoes: 0,
  },
  {
    person: 'teo',
    name: 'Teo',
    aliases: [],
    owner: false,
    ratings: 0,
    vetoes: 0,
  },
  {
    person: 'vera',
    name: 'Vera',
    aliases: [],
    owner: true,
    ratings: 0,
    vetoes: 0,
  },
]

export const IARA_PAGE: Props<typeof PersonScreen>['page'] = {
  person: 'iara',
  name: 'Iara',
  aliases: [],
  owner: false,
  vetoes: [],
  stated: [],
  reports: [],
  seen: [],
  watched: { films: 12, viewings: 14, shows: 0 },
  openQuestions: [],
  favorites: [],
  predictionError: { films: 11, meanAbsoluteError: 1.2 },
  ratings: [
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      originalTitle: null,
      rating: 4,
      date: '2025-08-30',
      source: 'Letterboxd da Iara',
      kind: 'rating',
      factId: 'notas:f4b506c39d2a',
    },
    {
      filmId: 'tt9000101',
      title: 'O Farol de Areia',
      originalTitle: null,
      rating: 3,
      date: '2025-04-12',
      source: 'Letterboxd da Iara',
      kind: 'rating',
      factId: 'notas:baca9076ca89',
    },
  ],
  items: [
    {
      target: 'tt9000401',
      title: 'Fronteira',
      favorite: false,
      rating: 8,
      derived: false,
      editable: false,
    },
    {
      target: 'tt9000101',
      title: 'O Farol de Areia',
      favorite: false,
      rating: 6,
      derived: false,
      editable: false,
    },
    {
      target: 'silly_comedy',
      title: 'comédia boba',
      favorite: false,
      vetoOnly: true,
    },
    {
      target: 'slow',
      title: 'lento',
      favorite: false,
      vetoOnly: true,
    },
    {
      target: 'violent',
      title: 'violento',
      favorite: false,
      vetoOnly: true,
    },
  ],
  tagGroups: [
    {
      key: 'silly_comedy',
      label: 'comédia boba',
    },
    {
      key: 'slow',
      label: 'lento',
    },
    {
      key: 'violent',
      label: 'violento',
    },
  ],
  viewer: {
    person: 'bruno',
    name: 'Bruno',
    admin: false,
  },
  sessions: {
    total: 0,
    recent: [],
    satisfaction: null,
  },
  imported: false,
  likes: {
    person: 'iara',
    liked: 1,
    genres: [],
    directors: [],
  },
  compatibility: {
    person: 'iara',
    minShared: 10,
    others: [
      {
        person: 'bruno',
        name: 'Bruno',
        shared: 11,
        agreement: 0.86,
        agree: [
          {
            filmId: 'tt9000401',
            title: 'Fronteira',
            year: 2013,
            mine: 8,
            theirs: 8,
          },
        ],
        diverge: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            mine: 5,
            theirs: 10,
          },
        ],
      },
    ],
  },
  ratingMode: true,
  progress: {
    rated: 2,
    needed: 20,
  },
}

export const IARA_IMPORTS: Props<typeof PersonImportsScreen>['page'] &
  Props<typeof PersonExportScreen>['page'] = {
  person: 'iara',
  name: 'Iara',
  imports: [],
  letterboxd: {
    person: 'iara',
    films: 0,
    resolved: {
      wikidata: 0,
      tmdb: 0,
      manual: 0,
    },
    discarded: {
      wikidata: 0,
      tmdb: 0,
      manual: 0,
    },
    queued: 0,
    queue: [],
    discardedItems: [],
  },
  trakt: {
    ratings: 0,
    seen: 0,
    watchlist: 0,
  },
  imdb: {
    ratings: 0,
    watchlist: 0,
  },
  simkl: {
    ratings: 0,
    seen: 0,
    watchlist: 0,
  },
  tvtime: {
    ratings: 0,
    seen: 0,
    stated: 0,
    watchlist: 0,
  },
  csv: {
    ratings: 0,
    seen: 0,
    stated: 0,
    watchlist: 0,
  },
  netflix: {
    ratings: 0,
    seen: 0,
    stated: 0,
    watchlist: 0,
    series: 0,
  },
  films: {
    trakt: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
    imdb: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
    simkl: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
    tvtime: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
    csv: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
    netflix: {
      rated: 0,
      seen: 0,
      watchlist: 0,
    },
  },
  leftOut: {
    trakt: [],
    imdb: [],
    simkl: [],
    tvtime: [],
    csv: [],
    netflix: [],
  },
  own: false,
  traktLink: {
    available: false,
    connected: false,
  },
}

export const ROSA_CLAIM: Props<typeof ClaimKeeper>['page'] = {
  name: 'Rosa',
  state: {
    claimable: true,
    live: null,
  },
  address: null,
}
