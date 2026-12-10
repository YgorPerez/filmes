// A Pessoa's page for its stories (`person.stories.tsx`,
// `my-taste-page.stories.tsx`): Iara, kept by Bruno, and Bruno's own.
import type { ComponentProps } from 'react'
import type { PersonScreen } from './person'

// The screen's own props: the story leaves the server module alone.
type PersonPage = Exclude<
  ComponentProps<typeof PersonScreen>['page'],
  'unknown' | null
>

export const IARA: PersonPage = {
  person: 'iara',
  name: 'Iara',
  aliases: ['ia'],
  owner: false,
  viewer: { person: 'bruno', name: 'Bruno', admin: false },
  vetoes: [
    {
      text: 'nunca vê terror',
      target: 'Q9001801',
      label: 'Terror',
      date: '2026-11-19',
      factId: 'vetos:1',
    },
  ],
  stated: [
    {
      text: 'adoro os filmes dela',
      source: 'questionário',
      date: '2026-11-17',
      specific: true,
      reaction: 'love',
      target: 'Q9000018',
      label: 'Sofia Rangel',
      kind: 'stated',
      strength: 'strong',
      rating: null,
      factId: 'declarados:1',
    },
    {
      text: 'Ótimo',
      source: 'Letterboxd da Iara',
      date: '2025-01-01',
      specific: true,
      reaction: null,
      target: 'tt9000101',
      label: 'O Farol de Areia',
      kind: 'stated',
      strength: 'moderate',
      rating: null,
      factId: 'letterboxd:1',
    },
  ],
  reports: [
    {
      text: 'odeia filme lento',
      source: 'descrição do Dono',
      date: '2026-11-16',
      specific: false,
      reaction: null,
      target: null,
      label: null,
      kind: 'report',
      strength: 'weak',
      rating: null,
      factId: 'relatos:1',
    },
  ],
  seen: [
    {
      film: 'tt9000602',
      title: 'Casa Cheia',
      rating: 4.5,
      date: '2026-11-15',
      source: 'conversa com o Dono',
      factId: 'vistos:1',
    },
  ],
  favorites: [],
  openQuestions: [
    {
      text: 'a Iara curte terror?',
      subject: 'Q9001801',
      label: 'Terror',
      date: '2026-11-14',
      skips: 1,
      factId: 'perguntas_abertas:1',
    },
    {
      text: 'curte comédia boba?',
      subject: 'silly_comedy',
      label: 'comédia boba',
      date: '2026-11-14',
      skips: 1,
      factId: 'perguntas_abertas:2',
    },
  ],
  ratings: [
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      originalTitle: null,
      rating: 4,
      date: '2025-08-30',
      source: 'Letterboxd da Iara',
      kind: 'rating',
      factId: 'notas:1',
    },
  ],
  tagGroups: [
    { key: 'silly_comedy', label: 'comédia boba' },
    { key: 'slow', label: 'lento' },
  ],
  sessions: { total: 0, recent: [], satisfaction: null },
  imported: false,
  compatibility: null,
  likes: {
    person: 'iara',
    liked: 3,
    genres: ['Drama', 'Crime'],
    directors: ['Rui Tavares'],
  },
}

export const WITH_HISTORY: PersonPage = {
  ...IARA,
  predictionError: { meanAbsoluteError: 1.2, films: 30 },
  ratings: Array.from({ length: 30 }, (_, i) => ({
    filmId: `tt90004${String(i + 1).padStart(2, '0')}`,
    title: i === 0 ? 'Fronteira' : `Filme ${i + 1}`,
    originalTitle: null,
    rating: 3 + (i % 5) / 2,
    date: '2025-08-30',
    source: 'Letterboxd da Iara',
    kind: 'rating',
    factId: `notas:${i + 1}`,
  })),
}

export const OWN: PersonPage = {
  ...WITH_HISTORY,
  person: 'bruno',
  name: 'Bruno',
  owner: true,
}
