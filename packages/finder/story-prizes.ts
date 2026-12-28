import type { TitlePrize, TitleScore } from './prizes'

// The prizes, lists and scores of the strip's stories (#4526), on the app and
// on the site: every seal, and one prize with no seal of its own.

export const EVERY_PRIZE: readonly TitlePrize[] = [
  { id: 'Q102427', name: 'Oscar de melhor filme', kind: 'win' },
  { id: 'Q179808', name: 'Palma de Ouro', kind: 'win' },
  { id: 'Q209459', name: 'Leão de Ouro', kind: 'win' },
  { id: 'Q9000902', name: 'Kikito de melhor filme', kind: 'win' },
  {
    id: 'Q105304',
    name: 'Oscar de melhor filme internacional',
    kind: 'nomination',
  },
  { id: 'Q844804', name: 'Grande Prêmio de Cannes', kind: 'nomination' },
  { id: 'Q154590', name: 'Urso de Ouro', kind: 'nomination' },
  { id: 'Q1204187', name: 'Criterion Collection', kind: 'list' },
  { id: 'Q42369', name: 'Competição de Cannes', kind: 'list' },
  { id: 'Q130871', name: 'Competição de Berlim', kind: 'list' },
  { id: 'Q49024', name: 'Competição de Veneza', kind: 'list' },
]

export const SOME_PRIZES: readonly TitlePrize[] = [
  EVERY_PRIZE[1]!,
  EVERY_PRIZE[4]!,
  EVERY_PRIZE[7]!,
]

export const SCORES: readonly TitleScore[] = [
  { source: 'Rotten Tomatoes', score: 93 },
  { source: 'Metacritic', score: 8 },
]
