// Group Estatísticas for the stories and the tests of the page (#623): two
// Presentes with three told Sessions, four with one, and a group with
// Sessions but no Feedback yet.

import type { GroupStats } from '@filmes/engine'
import type { GroupStatsPage } from '#/platform/group-stats'

const NONE: GroupStats = {
  people: [],
  sessions: 0,
  withFeedback: 0,
  versionsPerSession: 0,
  chosen: [],
  pickedBy: [],
  mostSwapped: [],
  moods: [],
  constraints: [],
  satisfaction: [],
  bets: [],
  compatibility: [],
}

export const TWO: GroupStatsPage = {
  people: [
    { slug: 'bruno', name: 'Bruno' },
    { slug: 'iara', name: 'Iara' },
  ],
  covers: {},
  reviewYears: [2026, 2025],
  /** Teo was at a Session of the two and reacted (#1233). */
  names: { bruno: 'Bruno', iara: 'Iara', teo: 'Teo' },
  stats: {
    ...NONE,
    people: ['bruno', 'iara'],
    sessions: 4,
    withFeedback: 3,
    versionsPerSession: 1.75,
    chosen: [
      {
        session: '2026-11-18-iara',
        date: '2026-11-18',
        film: 'tt0000003',
        title: 'Quermesse',
        reactions: [
          { person: 'bruno', rating: 8, reaction: null },
          { person: 'iara', rating: null, reaction: 'liked' },
          { person: 'teo', rating: 6, reaction: null },
        ],
        pickedBy: ['iara'],
      },
      {
        session: '2026-11-11-iara',
        date: '2026-11-11',
        film: 'tt0000002',
        title: 'Cais 2',
        reactions: [{ person: 'bruno', rating: 6, reaction: null }],
        pickedBy: ['bruno'],
      },
      {
        session: '2026-11-11-iara-2',
        date: '2026-11-11',
        film: 'tt0000001',
        title: 'O Farol de Areia',
        reactions: [],
        pickedBy: ['bruno', 'iara'],
      },
    ],
    pickedBy: [
      { name: 'bruno', count: 2 },
      { name: 'iara', count: 2 },
    ],
    mostSwapped: [
      {
        film: 'tt0000004',
        title: 'As Horas Lentas',
        count: 2,
        by: [{ name: 'iara', count: 2 }],
      },
      {
        film: 'tt0000005',
        title: null,
        count: 1,
        by: [{ name: 'bruno', count: 1 }],
      },
    ],
    moods: [
      { name: 'leve', count: 3 },
      { name: 'sombrio', count: 1 },
    ],
    constraints: [{ name: 'até 2h', count: 2 }],
    satisfaction: [
      {
        session: '2026-11-11-iara',
        date: '2026-11-11',
        people: [
          { person: 'bruno', satisfaction: 0.6 },
          { person: 'iara', satisfaction: null },
        ],
        disagreement: null,
      },
      {
        session: '2026-11-11-iara-2',
        date: '2026-11-11',
        people: [
          { person: 'bruno', satisfaction: 0.6 },
          { person: 'iara', satisfaction: 0.5 },
        ],
        disagreement: 0.1,
      },
      {
        session: '2026-11-18-iara',
        date: '2026-11-18',
        people: [
          { person: 'bruno', satisfaction: 0.7 },
          { person: 'iara', satisfaction: 1 },
        ],
        disagreement: 0.3,
      },
    ],
    bets: [
      { person: 'bruno', successes: 3, failures: 1, rate: 0.75 },
      { person: 'iara', successes: 0, failures: 0, rate: null },
    ],
    compatibility: [{ people: ['bruno', 'iara'], shared: 14, agreement: 0.82 }],
  },
}

export const FOUR: GroupStatsPage = {
  people: [
    { slug: 'bruno', name: 'Bruno' },
    { slug: 'iara', name: 'Iara' },
    { slug: 'teo', name: 'Teo' },
    { slug: 'rosa', name: 'Rosa' },
  ],
  names: { bruno: 'Bruno', iara: 'Iara', teo: 'Teo', rosa: 'Rosa' },
  covers: {},
  reviewYears: [],
  stats: {
    ...NONE,
    people: ['bruno', 'iara', 'teo', 'rosa'],
    sessions: 1,
    withFeedback: 1,
    versionsPerSession: 1,
    chosen: [
      {
        session: '2026-11-20-iara-teo-rosa',
        date: '2026-11-20',
        film: 'tt0000001',
        title: 'O Farol de Areia',
        reactions: [
          { person: 'bruno', rating: 9, reaction: null },
          { person: 'iara', rating: 7, reaction: null },
          { person: 'teo', rating: null, reaction: 'neutral' },
          { person: 'rosa', rating: null, reaction: 'disliked' },
        ],
        pickedBy: ['teo'],
      },
    ],
    pickedBy: [{ name: 'teo', count: 1 }],
    moods: [{ name: 'pra rir', count: 1 }],
    satisfaction: [
      {
        session: '2026-11-20-iara-teo-rosa',
        date: '2026-11-20',
        people: [
          { person: 'bruno', satisfaction: 0.9 },
          { person: 'iara', satisfaction: 0.7 },
          { person: 'teo', satisfaction: 0.5 },
          { person: 'rosa', satisfaction: 0 },
        ],
        disagreement: 0.9,
      },
    ],
    bets: [
      { person: 'bruno', successes: 1, failures: 0, rate: 1 },
      { person: 'iara', successes: 0, failures: 1, rate: 0 },
      { person: 'teo', successes: 0, failures: 0, rate: null },
      { person: 'rosa', successes: 0, failures: 0, rate: null },
    ],
    compatibility: [
      { people: ['bruno', 'iara'], shared: 14, agreement: 0.82 },
      { people: ['bruno', 'teo'], shared: 6, agreement: 0.64 },
      { people: ['iara', 'rosa'], shared: 1, agreement: 0.4 },
    ],
  },
}

export const NO_FEEDBACK: GroupStatsPage = {
  people: TWO.people,
  names: { bruno: 'Bruno', iara: 'Iara' },
  covers: {},
  reviewYears: [],
  stats: {
    ...NONE,
    people: ['bruno', 'iara'],
    sessions: 2,
    versionsPerSession: 1.5,
    mostSwapped: [
      {
        film: 'tt0000004',
        title: 'As Horas Lentas',
        count: 1,
        by: [{ name: 'iara', count: 1 }],
      },
    ],
    moods: [{ name: 'leve', count: 2 }],
    bets: [
      { person: 'bruno', successes: 0, failures: 0, rate: null },
      { person: 'iara', successes: 0, failures: 0, rate: null },
    ],
    compatibility: [{ people: ['bruno', 'iara'], shared: 14, agreement: 0.82 }],
  },
}

export const NEVER: GroupStatsPage = {
  people: TWO.people,
  names: { bruno: 'Bruno', iara: 'Iara' },
  covers: {},
  reviewYears: [],
  stats: { ...NONE, people: ['bruno', 'iara'] },
}
