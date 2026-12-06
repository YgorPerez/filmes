// @vitest-environment jsdom
// A Casa's Estatísticas (#626): the group's slips over the Casa's Sessions,
// a line with no Session yet, and the alert when the engine is out.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { NEVER, TWO } from './group-stats.fixture'
import { HouseholdStatsSection } from './household-stats'
import { HOUSEHOLD_STATS } from './household-stats.copy'

afterEach(cleanup)

// the Casa's Estatísticas:
it('shows the group’s slips under its own heading', () => {
  render(<HouseholdStatsSection stats={TWO} />)
  const section = within(
    screen.getByRole('region', { name: HOUSEHOLD_STATS.title }),
  )
  expect(
    within(
      section.getByRole('region', { name: 'Filmes escolhidos' }),
    ).getByText('Quermesse'),
  ).toBeTruthy()
  expect(section.getByRole('region', { name: 'Satisfação' })).toBeTruthy()
})

it('says there is no Session yet, or that the stats did not open', () => {
  render(<HouseholdStatsSection stats={NEVER} />)
  expect(screen.getByText(HOUSEHOLD_STATS.none)).toBeTruthy()
  cleanup()
  render(<HouseholdStatsSection stats={null} />)
  expect(screen.getByText(HOUSEHOLD_STATS.unavailable)).toBeTruthy()
})
