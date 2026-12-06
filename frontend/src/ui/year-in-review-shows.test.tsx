// @vitest-environment jsdom
// Her Séries de TV in the Retrospectiva (#629): the year's episodes, the
// shows she watched most and those she finished, alone under "Séries" or
// after the films under "Tudo", and what a kind without any says.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import type { StatsKind } from '#/content/paths'
import type { YearInReviewPage } from '#/platform/year-in-review'
import { BRUNO_SHOWS_2025 } from './stats.fixture'
import { YearInReviewScreen } from './year-in-review'
import {
  EMPTY_REVIEW,
  FULL_YEAR,
  SHOWS_ONLY_YEAR,
} from './year-in-review.fixture'

afterEach(cleanup)

const show = (page: YearInReviewPage, kind: StatsKind, own = false) =>
  render(
    <YearInReviewScreen
      slug="lia"
      own={own}
      year={2025}
      page={page}
      kind={kind}
    />,
  )

const shows = () => screen.getByRole('region', { name: 'Séries do ano' })

it('tells her shows of the year', () => {
  show(SHOWS_ONLY_YEAR, 'shows')
  const chapter = within(shows())
  expect(chapter.getByText('22 episódios de 2 séries.')).toBeTruthy()
  expect(chapter.getByText('17 horas de episódios.')).toBeTruthy()
  expect(chapter.getByText('1 série começada no ano.')).toBeTruthy()
  expect(chapter.getByText('Vila Serena (2019–2022)')).toBeTruthy()
  expect(chapter.getByText('12 episódios')).toBeTruthy()
  expect(chapter.getByText('Terminou')).toBeTruthy()
})

it('puts her shows after the films under "Tudo"', () => {
  show(
    {
      ...FULL_YEAR,
      review: { ...FULL_YEAR.review, shows: BRUNO_SHOWS_2025 },
    },
    'all',
  )
  expect(screen.getByRole('region', { name: 'Sessões' })).toBeTruthy()
  expect(within(shows()).getByText('22 episódios de 2 séries.')).toBeTruthy()
})

it('says a year without shows, hers or another’s', () => {
  show(EMPTY_REVIEW, 'shows', true)
  expect(
    screen.getByText('Nenhum episódio com data de quando você viu em 2025.'),
  ).toBeTruthy()
  cleanup()
  show(EMPTY_REVIEW, 'shows')
  expect(
    screen.getByText('Nenhum episódio com data de quando Iara viu em 2025.'),
  ).toBeTruthy()
})
