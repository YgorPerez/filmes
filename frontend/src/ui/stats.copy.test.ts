// The words of the Estatísticas (#620, map #586): the singular and the
// plural of each count, the signed differences and the shows' labels.
import { expect, it } from 'vite-plus/test'
import { languageName, monthName, STATS } from './stats-kinds'

it('names a month, and keeps what is not one', () => {
  expect(monthName('2025-03')).toBe('mar.')
  expect(monthName('2025-13')).toBe('2025-13')
})

it('counts one and many in the tiles and the notes', () => {
  const { tiles } = STATS
  expect([tiles.films(1), tiles.hours(1)]).toEqual(['filme', 'hora'])
  expect([tiles.directors(1), tiles.countries(1)]).toEqual(['diretor', 'país'])
  expect([tiles.directors(2), tiles.countries(2)]).toEqual([
    'diretores',
    'países',
  ])
  expect(STATS.withoutDuration(1)).toBe(
    '1 filme sem duração conhecida ficou fora das horas.',
  )
  expect(STATS.ratings.lead(1, 8)).toBe('1 Nota de filme, média 8 de 10.')
  expect(STATS.ratings.lead(995, 7.14, 1)).toBe(
    '995 Notas de filmes, média 7,1 de 10. A Nota de 1 série fica fora desta conta.',
  )
  expect(STATS.ratings.none(2)).toBe(
    'Nenhuma Nota nos filmes vistos. As Notas de 2 séries ficam fora desta conta.',
  )
  expect(STATS.calendar.inYear(2025, 1)).toBe('lançado em 2025')
  expect(STATS.calendar.earlier(2)).toBe('lançados antes')
  expect(STATS.back(true, 'Bruno')).toBe('Você')
  expect(STATS.link(true, 'Bruno')).toBe('Suas estatísticas')
  expect(STATS.link(false, 'Bruno')).toBe('Estatísticas de Bruno')
  expect(STATS.empty(false, 'Bruno')).toContain('o Letterboxd de Bruno')
  expect(STATS.emptyYear(true, 'Bruno', 2024)).toBe(
    'Você não tem nenhum filme visto com data em 2024.',
  )
})

it('says the calendar in one and many', () => {
  const { calendar } = STATS
  expect(calendar.streak(1)).toBe('semana na maior sequência')
  expect(calendar.busyDays(1)).toBe('dia com 2 ou mais filmes')
  expect(calendar.busyDays(3)).toBe('dias com 2 ou mais filmes')
  expect([calendar.first(1), calendar.first(2)]).toEqual([
    'primeira vez',
    'primeiras vezes',
  ])
  expect(calendar.streakSpan('2025-01-05', '2025-02-09')).toBe(
    'A maior sequência de semanas com filme foi de 5 jan a 9 fev de 2025.',
  )
  expect(calendar.streakSpan('2024-12-30', '2025-01-12')).toBe(
    'A maior sequência de semanas com filme foi de 30 dez 2024 a 12 jan 2025.',
  )
  expect(calendar.streakSpan('2024-01-10', '2024-01-10')).toBe(
    'A maior sequência de semanas com filme: 1 semana (10 jan 2024).',
  )
  expect(calendar.undated(7)).toBe(
    'O calendário conta as 7 vezes com data; os filmes vistos sem dia ficam fora dele.',
  )
})

it('says a language as one says it (#1044)', () => {
  expect(
    [
      'língua hindi',
      'língua inglesa',
      'língua portuguesa',
      'língua alemã',
      'língua espanhola',
      'língua russa',
      'língua italiana',
      'língua persa',
      'japonês',
    ].map(languageName),
  ).toEqual([
    'hindi',
    'inglês',
    'português',
    'alemão',
    'espanhol',
    'russo',
    'italiano',
    'persa',
    'japonês',
  ])
})

it('says a mean of 0 against the IMDb as the same Nota (#1044)', () => {
  expect(STATS.crowd.lead(null, 0.02, 0.33)).toBe(
    'Você dá em média a mesma nota que o IMDb; em 33% dos filmes, a sua nota é maior.',
  )
})

it('signs the difference to the IMDb', () => {
  expect(STATS.crowd.row(8, 7.5, 0.5)).toBe('8 · IMDb 7,5 · +0,5')
  expect(STATS.crowd.row(6, 7.4, -1.4)).toBe('6 · IMDb 7,4 · −1,4')
  expect(STATS.crowd.row(7, 7, 0)).toBe('7 · IMDb 7 · 0')
  expect(STATS.crowd.lead(null, 0.25, 0.5)).toBe(
    'Você dá em média 0,3 a mais que o IMDb; em 50% dos filmes, a sua nota é maior.',
  )
  expect(STATS.crowd.lead('Iara', -0.8, 0.18)).toBe(
    'Iara dá em média 0,8 a menos que o IMDb; em 18% dos filmes, a nota de Iara é maior.',
  )
})

it('says the watchlist with or without the year', () => {
  const { progress } = STATS
  expect(progress.lead(2025)).toBe(
    'Quantos filmes de cada lista foram vistos em 2025.',
  )
  expect(progress.watchlistLead(1, 3, 1, null)).toBe(
    '1 filme na lista agora. Dos 3 filmes que já estiveram nela, 1 foi visto.',
  )
  expect(progress.watchlistLead(4, 10, 2, 2025)).toBe(
    '4 filmes na lista agora. Dos 10 filmes que já estiveram nela, 2 foram vistos em 2025.',
  )
})

it('counts the shows in one and many', () => {
  const { shows } = STATS
  expect(Object.values(shows.tiles).map((f) => f(1))).toEqual([
    'série',
    'episódio',
    'hora de episódios',
    'terminada',
  ])
  expect(Object.values(shows.tiles).map((f) => f(2))).toEqual([
    'séries',
    'episódios',
    'horas de episódios',
    'terminadas',
  ])
  expect(shows.started(1, null)).toBe('1 série começada com data.')
  expect(shows.started(2, null)).toBe('2 séries começadas com data.')
  expect(shows.started(1, 2025)).toBe('1 série começada em 2025.')
  expect(shows.started(3, 2025)).toBe('3 séries começadas em 2025.')
  expect(shows.withoutDuration(1)).toBe(
    '1 episódio sem duração conhecida ficou fora das horas.',
  )
  expect(shows.withoutDuration(4)).toBe(
    '4 episódios sem duração conhecida ficaram fora das horas.',
  )
  expect(shows.finishedOn('2025-11-03')).toBe('terminou em 3 nov 2025')
  expect(STATS.all.hours(1)).toBe('hora no total')
  expect(STATS.all.hours(5)).toBe('horas no total')
})

it('labels a show by its years', () => {
  const { label } = STATS.shows
  expect(label('Vila Serena', null, null)).toBe('Vila Serena')
  expect(label('Vila Serena', 2019, null)).toBe('Vila Serena (2019–)')
  expect(label('Vila Serena', 2019, 2019)).toBe('Vila Serena (2019)')
  expect(label('Vila Serena', 2019, 2022)).toBe('Vila Serena (2019–2022)')
})

it('says she has no episode, hers or another’s, in a year or ever', () => {
  const { empty } = STATS.shows
  expect(empty(true, 'Bruno', null)).toMatch(
    /^Você não tem nenhum episódio visto\. /,
  )
  expect(empty(true, 'Bruno', 2025)).toMatch(
    /^Você não tem nenhum episódio visto com data em 2025\. /,
  )
  expect(empty(false, 'Bruno', null)).toBe(
    'Bruno não tem nenhum episódio visto.',
  )
})
