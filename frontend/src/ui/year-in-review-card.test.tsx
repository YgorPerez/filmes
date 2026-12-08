// The Retrospectiva's share image (#628): its films are her top Notas,
// or, without a Nota, the first and the last of the year once each; the
// story holds five and the link preview three.
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vite-plus/test'
import { PUBLIC_FULL_YEAR } from './public-stats.fixture'
import { YearInReviewCard } from './year-in-review-card'
import { cardFilms } from './year-in-review-card-films'
import { THIN_YEAR } from './year-in-review.fixture'

const thin = { ...THIN_YEAR.review, handle: 'quim', name: 'Quim' }

it('draws her top Notas, five in the story and three in the preview', () => {
  const { review } = PUBLIC_FULL_YEAR
  expect(cardFilms(review, 'story')).toEqual(review.top.slice(0, 5))
  expect(cardFilms(review, 'og')).toEqual(review.top.slice(0, 3))
})

it('draws the first and the last of the year without a Nota', () => {
  expect(cardFilms(thin, 'story').map((film) => film.filmId)).toEqual([
    thin.first?.filmId,
    thin.last?.filmId,
  ])
  expect(
    cardFilms({ ...thin, last: thin.first }, 'og').map((film) => film.filmId),
  ).toEqual([thin.first?.filmId])
})

it('writes her year and its films, with no poster to draw', () => {
  for (const format of ['story', 'og'] as const) {
    const svg = renderToStaticMarkup(
      <YearInReviewCard
        review={thin}
        format={format}
        posters={{}}
        address="cinema.example/u/quim/retrospectiva/2025"
      />,
    )
    expect(svg).toContain('Quim')
    expect(svg).toContain('cinema.example')
    expect(svg).toContain('Linha Cruzada')
    expect(svg).not.toContain('<image')
    // Spines only: nothing of TMDB's to credit (#1106).
    expect(svg).not.toContain('TMDB')
  }
})

it('credits TMDB once a poster came', () => {
  const film = thin.first!.filmId
  for (const format of ['story', 'og'] as const) {
    const svg = renderToStaticMarkup(
      <YearInReviewCard
        review={thin}
        format={format}
        posters={{ [film]: 'data:image/png;base64,AA==' }}
        address="cinema.example/u/quim/retrospectiva/2025"
      />,
    )
    expect(svg).toContain('<image')
    expect(svg).toContain('Pôsteres: TMDB')
  }
})
