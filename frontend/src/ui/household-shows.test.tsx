// @vitest-environment happy-dom
// The Progresso da Casa on a Casa's page (#526): "Vimos" and the sheet post
// to the Casa's address, the finished shows show, the undo of a marking
// goes there too, and a Casa with no show has no section.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { HouseholdShows } from './household-shows'
import { SHOW_PROGRESS } from './show-progress.copy'
import { HOUSEHOLD_SHOWS } from './show-progress.fixture'

afterEach(cleanup)

const fieldsOf = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form))

it('"Vimos" posts the next episode to the Casa, with no Pessoa', () => {
  render(<HouseholdShows shows={HOUSEHOLD_SHOWS} />)
  const seen = screen.getByRole('button', {
    name: 'Vimos T2E1 de Vila Serena',
  })
  const form = seen.closest('form')!
  expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/series')
  expect(fieldsOf(form)).toEqual({
    serie: 'tt9050701',
    ate: 'tt9050713',
    agora: 'sim',
  })
  expect(screen.getByText(SHOW_PROGRESS.finished)).toBeTruthy()
  expect(screen.getByText(SHOW_PROGRESS.together)).toBeTruthy()
})

it('the undo of a marking takes its episodes back from the Casa', () => {
  render(
    <HouseholdShows
      shows={HOUSEHOLD_SHOWS}
      done={{
        kind: 'marked',
        show: 'tt9050701',
        episodes: ['tt9050712', 'tt9050713'],
      }}
    />,
  )
  const status = screen.getByRole('status')
  expect(
    within(status).getByText('Vila Serena: 2 episódios marcados.'),
  ).toBeTruthy()
  const undo = within(status).getByRole('button', {
    name: SHOW_PROGRESS.undoLabel('Vila Serena'),
  })
  const form = undo.closest('form')!
  expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/series')
  expect([...new FormData(form)]).toEqual([
    ['serie', 'tt9050701'],
    ['acao', 'desfazer'],
    ['episodio', 'tt9050712'],
    ['episodio', 'tt9050713'],
  ])
})

it('a Casa with no show has no section', () => {
  const { container } = render(
    <HouseholdShows
      shows={{ household: 'casa-do-bruno', watching: [], finished: [] }}
    />,
  )
  expect(container.innerHTML).toBe('')
})
