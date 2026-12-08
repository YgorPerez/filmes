// The words of the Retrospectiva (#624, map #586): hers or another's, one
// or many.
import { expect, it } from 'vite-plus/test'
import { YEAR_IN_REVIEW_CARD } from './year-in-review-card.copy'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

it('speaks to her or of her', () => {
  expect(YEAR_IN_REVIEW.lead(true, 'Ana', 2025)).toBe(
    'O seu 2025 no cinema, contado pelos filmes que você viu com data.',
  )
  expect(YEAR_IN_REVIEW.empty(true, 'Ana', 2025)).toMatch(
    /^Nenhum filme com data de quando você viu em 2025\./,
  )
  expect(YEAR_IN_REVIEW.empty(false, 'Ana', 2025)).toMatch(
    /^Nenhum filme com data de quando Ana viu em 2025\./,
  )
  expect(YEAR_IN_REVIEW.shows.empty(true, 'Ana', 2025)).toBe(
    'Nenhum episódio com data de quando você viu em 2025.',
  )
  expect(YEAR_IN_REVIEW.shows.empty(false, 'Ana', 2025)).toBe(
    'Nenhum episódio com data de quando Ana viu em 2025.',
  )
})

it('counts one and many', () => {
  const { tiles } = YEAR_IN_REVIEW
  expect([tiles.films(1), tiles.hours(1), tiles.viewings(1)]).toEqual([
    'filme',
    'hora',
    'vez, com as Reprises',
  ])
  expect([tiles.films(2), tiles.hours(2), tiles.viewings(2)]).toEqual([
    'filmes',
    'horas',
    'vezes, com as Reprises',
  ])
  expect(YEAR_IN_REVIEW.withoutDuration(1)).toBe(
    '1 filme sem duração conhecida ficou fora das horas.',
  )
  expect(YEAR_IN_REVIEW.withoutDuration(2)).toBe(
    '2 filmes sem duração conhecida ficaram fora das horas.',
  )
  expect(YEAR_IN_REVIEW.milestone(100)).toBe('100º filme do ano')
  expect(YEAR_IN_REVIEW.numbers.repeats(1, 1)).toBe(
    '1 filme pela primeira vez e 1 Reprise.',
  )
  expect(YEAR_IN_REVIEW.numbers.released(2025, 1, 3)).toBe(
    '1 filme lançado em 2025 e 3 filmes mais antigos.',
  )
  expect(YEAR_IN_REVIEW.numbers.released(2025, 2, 1)).toBe(
    '2 filmes lançados em 2025 e 1 filme mais antigo.',
  )
  expect(YEAR_IN_REVIEW.numbers.streak(1, '5 de jan.', '11 de jan.')).toBe(
    'A maior sequência: 1 semana com filme, de 5 de jan. a 11 de jan.',
  )
  expect(YEAR_IN_REVIEW.numbers.streak(1, '10 de jan.', '10 de jan.')).toBe(
    'A maior sequência: 1 semana com filme (10 de jan.).',
  )
  expect(YEAR_IN_REVIEW.sessions.count(0)).toBe('Nenhuma Sessão no ano.')
  expect(YEAR_IN_REVIEW.sessions.count(1)).toBe('1 Sessão no ano.')
  expect(YEAR_IN_REVIEW.sessions.count(4)).toBe('4 Sessões no ano.')
})

it('counts her shows of the year in one and many', () => {
  const { shows } = YEAR_IN_REVIEW
  expect(shows.lead(1, 1)).toBe('1 episódio de 1 série.')
  expect(shows.lead(12, 3)).toBe('12 episódios de 3 séries.')
  expect(shows.hours(1)).toBe('1 hora de episódios.')
  expect(shows.hours(9)).toBe('9 horas de episódios.')
  expect(shows.started(1)).toBe('1 série começada no ano.')
  expect(shows.started(2)).toBe('2 séries começadas no ano.')
  expect(shows.episodes(1)).toBe('1 episódio')
  expect(shows.episodes(7)).toBe('7 episódios')
  expect(YEAR_IN_REVIEW.link.year(2025)).toBe('Retrospectiva de 2025')
})

it('counts one and many on the share image', () => {
  const card = YEAR_IN_REVIEW_CARD
  expect([card.films(1), card.hours(1), card.viewings(1)]).toEqual([
    'filme',
    'hora',
    'vez',
  ])
  expect([card.films(2), card.hours(2), card.viewings(2)]).toEqual([
    'filmes',
    'horas',
    'vezes',
  ])
  expect(card.summary(1, 1)).toBe('1 filme · 1 hora')
  expect(card.summary(12, 30)).toBe('12 filmes · 30 horas')
})
