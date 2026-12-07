// @vitest-environment jsdom
// "Quem cuida de você" on Meu gosto (#518): each Conta that keeps her, with
// a "Tirar" that posts the keeper's slug to her page's action.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseAction } from '#/content/person-action'
import { KeepersFold } from './person-keepers'
import { KEEPERS } from './person-keepers.copy'

afterEach(cleanup)

const KEEPERS_LIST = [
  { person: 'bruno', name: 'Bruno' },
  { person: 'vera', name: 'Vera' },
]

describe('KeepersFold', () => {
  it('lists her keepers, each with a form that takes it away', () => {
    render(<KeepersFold slug="iara" keepers={KEEPERS_LIST} open />)

    expect(screen.getByText(KEEPERS.title(2))).toBeTruthy()
    const form = screen.getByRole('form', { name: KEEPERS.confirm('Vera') })
    expect(form.getAttribute('action')).toBe('/pessoas/iara/acao')
    expect(parseAction(new FormData(form as HTMLFormElement))).toEqual({
      kind: 'dropKeeper',
      keeper: 'vera',
    })
    expect(
      within(form).getByRole('button', { name: KEEPERS.confirm('Vera') }),
    ).toBeTruthy()
  })

  it('shows nothing without a keeper', () => {
    const { container } = render(<KeepersFold slug="iara" keepers={[]} />)
    expect(container.innerHTML).toBe('')
  })

  it('still says what taking the last keeper away did', () => {
    render(
      <KeepersFold slug="iara" keepers={[]} status={<p>Tirado agora.</p>} />,
    )
    expect(screen.getByText('Tirado agora.')).toBeTruthy()
    expect(screen.queryByText(KEEPERS.title(0))).toBeNull()
  })
})
