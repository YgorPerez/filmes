// The Perfil's Estatísticas and Retrospectiva for the stories (#627): the
// fixtures of her own pages as the engine gives them to a visitor, without
// the watchlist, her Sessions or the Filme escolhido.

import type { PublicStats } from '@filmes/engine'
import type { PublicYearInReviewPage } from '#/platform/public-stats'
import type { StatsPage } from '#/platform/stats'
import type { YearInReviewPage } from '#/platform/year-in-review'
import { EMPTY, FULL, YEAR } from './stats.fixture'
import { EMPTY_REVIEW, FULL_YEAR } from './year-in-review.fixture'

const publicOf = (page: StatsPage, handle: string): PublicStats => {
  const { stats } = page
  return {
    handle,
    name: page.name,
    period: stats.period,
    reviewYears: page.reviewYears,
    totals: stats.totals,
    ratings: stats.ratings,
    decades: stats.decades,
    calendar: stats.calendar,
    genres: stats.genres,
    countries: stats.countries,
    languages: stats.languages,
    crew: stats.crew,
    mostWatchedFilms: stats.mostWatchedFilms,
    crowd: stats.crowd,
    themes: stats.themes,
    shows: stats.shows,
    tabs: stats.tabs,
    progress: {
      lists: stats.progress.lists,
      awards: stats.progress.awards,
      topRated: stats.progress.topRated,
      series: stats.progress.series,
    },
  }
}

const reviewOf = (
  page: YearInReviewPage,
  handle: string,
): PublicYearInReviewPage => {
  const { review } = page
  return {
    covers: page.covers,
    review: {
      handle,
      name: page.name,
      person: review.person,
      year: review.year,
      totals: review.totals,
      first: review.first,
      last: review.last,
      milestones: review.milestones,
      top: review.top,
      director: review.director,
      actor: review.actor,
      repeats: review.repeats,
      released: review.released,
      streak: review.streak,
      shows: review.shows,
    },
  }
}

export const PUBLIC_FULL = publicOf(FULL, 'bruno')
export const PUBLIC_YEAR = publicOf(YEAR, 'bruno')
export const PUBLIC_EMPTY = publicOf(EMPTY, 'iara')
export const PUBLIC_FULL_YEAR = reviewOf(FULL_YEAR, 'bruno')
export const PUBLIC_EMPTY_YEAR = reviewOf(EMPTY_REVIEW, 'iara')
