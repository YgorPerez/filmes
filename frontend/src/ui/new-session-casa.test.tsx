// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { NewSession } from './new-session'
import { goTo, OPTIONS, posted } from './new-session.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { ONLY_OURS } from './only-ours-open'
import { REQUEST_STEPS } from './request-step-events'
import { SESSIONS } from './session-actions'
import { ADJUST } from './request-limits'
import { CASA, chip, WITH_CASA } from './new-session-ours.fixture'

afterEach(cleanup)

{
  describe('a Casa’s chip (#1578)', () => {
    it('fills Quem, the Padrões and the line on the tap, posting nothing', async () => {
      const sent = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
      vi.stubGlobal('fetch', sent)
      try {
        render(
          <NewSession
            options={{
              ...WITH_CASA,
              households: [{ ...CASA, defaults: { moods: ['leve'] } }],
            }}
          />,
        )
        // The form remounts on the filled draft: read it again each time.
        const form = () =>
          screen.getByRole('form', {
            name: SESSIONS.form.label,
          }) as HTMLFormElement
        const user = userEvent.setup({ delay: null })
        await user.click(screen.getByRole('button', { name: 'Casa do Bruno' }))
        expect(sent).not.toHaveBeenCalled()
        expect(
          screen.getByText(REQUEST_STEPS.filled.household('Casa do Bruno')),
        ).toBeTruthy()
        expect(
          screen
            .getByRole('button', { name: 'Casa do Bruno' })
            .getAttribute('aria-pressed'),
        ).toBe('true')
        expect(document.activeElement?.textContent).toBe('Casa do Bruno')
        expect(posted(form())).toMatchObject({
          ok: {
            attendees: ['bruno', 'iara'],
            moods: ['leve'],
            household: 'casa-do-bruno',
          },
        })
        // "Sem Casa" takes the Casa away, keeping who came with it.
        await user.click(
          screen.getByRole('button', {
            name: HOUSEHOLD_DEFAULTS.chips.clear,
          }),
        )
        expect(sent).not.toHaveBeenCalled()
        expect(
          screen
            .getByRole('button', { name: 'Casa do Bruno' })
            .getAttribute('aria-pressed'),
        ).toBe('false')
        expect(posted(form())).not.toMatchObject({
          ok: { household: 'casa-do-bruno' },
        })
      } finally {
        vi.unstubAllGlobals()
      }
    })
  })

  describe('a Casa’s chip (#1578), second part', () => {
    it('turns Onde to Só o que temos with the Casa’s Serviços when its Padrões have it, as the server did (#1581)', async () => {
      const sent = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
      vi.stubGlobal('fetch', sent)
      try {
        render(
          <NewSession
            options={{
              ...WITH_CASA,
              households: [{ ...CASA, defaults: { onlyOurs: {} } }],
            }}
          />,
        )
        const user = userEvent.setup({ delay: null })
        await user.click(screen.getByRole('button', { name: 'Casa do Bruno' }))
        expect(sent).not.toHaveBeenCalled()
        await goTo(user, 'onde')
        expect(chip()).toHaveProperty('checked', true)
        expect(
          screen
            .getByText('Netflix e Max, da Casa do Bruno')
            .closest('#passo-onde [hidden]'),
        ).toBeNull()
        expect(
          posted(
            screen.getByRole('form', {
              name: SESSIONS.form.label,
            }) as HTMLFormElement,
          ),
        ).toMatchObject({
          ok: { household: 'casa-do-bruno', onlyOurs: {} },
        })
      } finally {
        vi.unstubAllGlobals()
      }
    })
  })
}

{
  // The Clima and Onde leads follow what is picked (#1645): the Clima's
  // says what the switch and nada de do, Onde's shows only under Só o que
  // temos, and the services there only mark and unmark.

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
}
