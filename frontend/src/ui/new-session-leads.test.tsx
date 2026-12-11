// @vitest-environment happy-dom
// The Clima and Onde leads follow what is picked (#1645): the Clima's
// says what the switch and nada de do, Onde's shows only under Só o que
// temos, and the services there only mark and unmark.
import { cleanup, render, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ADJUST } from './adjust.copy'
import { NewSession } from './new-session'
import { goTo, OPTIONS } from './new-session.fixture'
import { ONLY_OURS } from './only-ours.copy'
import { REQUEST_STEPS } from './request-steps.copy'

afterEach(cleanup)

const step = (id: string) =>
  within(document.getElementById(`passo-${id}`) as HTMLElement)

describe('the leads follow what is picked (#1645)', () => {
  it('the Clima’s lead says when the Climas take films out', async () => {
    render(<NewSession options={OPTIONS} />)
    const user = userEvent.setup({ delay: null })
    await goTo(user, 'clima')
    const clima = step('clima')
    expect(clima.getByText(REQUEST_STEPS.clima.lead())).toBeTruthy()
    await user.click(clima.getByRole('button', { name: 'leve' }))
    await user.click(clima.getByRole('switch'))
    expect(
      clima.getByText(REQUEST_STEPS.clima.lead({ leve: 'include' })),
    ).toBeTruthy()
    expect(clima.queryByText(/não tira filme/)).toBeNull()
  })

  it('Onde’s lead and its services show only with Só o que temos, and a service only marks', async () => {
    render(<NewSession options={OPTIONS} />)
    const user = userEvent.setup({ delay: null })
    await goTo(user, 'onde')
    const onde = step('onde')
    expect(onde.getByText(ONLY_OURS.lead).closest('[hidden]')).not.toBeNull()
    await user.click(onde.getByRole('radio', { name: 'Só o que temos' }))
    expect(onde.getByText(ONLY_OURS.lead).closest('[hidden]')).toBeNull()
    // TMDB's list did not open, but the step lists its services: no error.
    expect(onde.queryByText(ONLY_OURS.noList)).toBeNull()
    expect(onde.getByRole('heading', { name: ADJUST.services })).toBeTruthy()
    const netflix = () => onde.getByRole('button', { name: /^Netflix/ })
    await user.click(netflix())
    expect(netflix().getAttribute('data-state')).toBe('include')
    await user.click(netflix())
    expect(netflix().getAttribute('data-state')).toBe('none')
  })
})
