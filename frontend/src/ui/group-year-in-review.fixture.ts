// Retrospectivas of a Casa and of a group for the stories and the tests
// of the page (#625): the Casa do Vôlei's year with three told Sessions, a
// group's thin year, and a year with no Session.

import type { GroupChosenFilm, GroupYearInReview } from '@filmes/engine'
import type { GroupYearInReviewPage } from '#/platform/group-year-in-review'

const PEOPLE = [
  { slug: 'bruno', name: 'Bruno' },
  { slug: 'iara', name: 'Iara' },
]

const DIVIDED: GroupChosenFilm = {
  session: '2025-03-08-bruno-iara',
  date: '2025-03-08',
  film: 'tt9000601',
  title: 'Pequenos Milagres',
  reactions: [
    { person: 'bruno', rating: 2, reaction: null },
    { person: 'iara', rating: 10, reaction: null },
  ],
  pickedBy: ['iara'],
}

const LIKED: GroupChosenFilm = {
  session: '2025-08-16-bruno-iara',
  date: '2025-08-16',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  reactions: [
    { person: 'bruno', rating: 9, reaction: null },
    { person: 'iara', rating: null, reaction: 'liked' },
  ],
  pickedBy: ['bruno'],
}

const QUIET: GroupChosenFilm = {
  session: '2025-11-29-bruno-iara',
  date: '2025-11-29',
  film: 'tt9000301',
  title: 'Cidade de Vidro',
  reactions: [],
  pickedBy: ['bruno', 'iara'],
}

const NONE: GroupYearInReview = {
  household: null,
  people: ['bruno', 'iara'],
  year: 2025,
  sessions: 0,
  withFeedback: 0,
  chosen: [],
  pickedBy: [],
  mostLiked: null,
  mostDivided: null,
  satisfaction: null,
  bets: [],
  mostSwapped: [],
}

export const CASA_YEAR: GroupYearInReviewPage = {
  people: PEOPLE,
  covers: {},
  review: {
    ...NONE,
    household: { slug: 'casa-do-volei', name: 'Casa do Vôlei' },
    sessions: 4,
    withFeedback: 3,
    chosen: [QUIET, LIKED, DIVIDED],
    pickedBy: [
      { name: 'bruno', count: 2 },
      { name: 'iara', count: 2 },
    ],
    mostLiked: { ...LIKED, liking: 0.95, spread: 0.1 },
    mostDivided: { ...DIVIDED, liking: 0.6, spread: 0.8 },
    satisfaction: {
      session: LIKED.session,
      date: LIKED.date,
      people: [
        { person: 'bruno', satisfaction: 0.55 },
        { person: 'iara', satisfaction: 1 },
      ],
      disagreement: 0.45,
    },
    bets: [
      { person: 'bruno', successes: 1, failures: 1, rate: 0.5 },
      { person: 'iara', successes: 0, failures: 0, rate: null },
    ],
    mostSwapped: [
      {
        film: 'tt9000201',
        title: 'Maré Baixa',
        count: 2,
        by: [{ name: 'iara', count: 2 }],
      },
    ],
  },
}

export const GROUP_YEAR: GroupYearInReviewPage = {
  people: PEOPLE,
  covers: {},
  review: {
    ...NONE,
    sessions: 1,
    withFeedback: 1,
    chosen: [DIVIDED],
    pickedBy: [{ name: 'iara', count: 1 }],
    mostDivided: { ...DIVIDED, liking: 0.6, spread: 0.8 },
    bets: [
      { person: 'bruno', successes: 0, failures: 0, rate: null },
      { person: 'iara', successes: 0, failures: 0, rate: null },
    ],
  },
}

export const EMPTY_YEAR: GroupYearInReviewPage = {
  people: PEOPLE,
  covers: {},
  review: NONE,
}
