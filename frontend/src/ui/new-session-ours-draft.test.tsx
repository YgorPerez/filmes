// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { goTo, night, OPTIONS, posted, show } from './new-session.fixture'
import { OFFERED } from './only-ours.fixture'
import { SESSIONS } from './session-actions'
import { chip, WITH_CASA } from './new-session-ours.fixture'

afterEach(cleanup)

{
  describe('Só o que temos (#500), third part', () => {
    it('opens on Só o que temos for a Casa whose Padrões have it (#1581)', async () => {
      render(
        <NewSession
          options={WITH_CASA}
          draft={{
            fields: {
              attendees: ['bruno'],
              household: 'casa-do-bruno',
              onlyOurs: {},
            },
            reading: null,
            filled: { by: 'household', name: 'Casa do Bruno' },
          }}
        />,
      )
      const form = screen.getByRole('form', { name: SESSIONS.form.label })
      const user = userEvent.setup({ delay: null })
      await goTo(user, 'onde')
      expect(chip()).toHaveProperty('checked', true)
      expect(
        screen
          .getByText('Netflix e Max, da Casa do Bruno')
          .closest('#passo-onde [hidden]'),
      ).toBeNull()
      expect(posted(form as HTMLFormElement)).toMatchObject({
        ok: { household: 'casa-do-bruno', onlyOurs: {} },
      })
    })
  })

  describe('Só o que temos (#500), from a draft', () => {
    it('with no Casa and no service marked, refuses it', async () => {
      const { user, form } = show()
      await goTo(user, 'onde')
      await user.click(chip())
      expect(posted(form)).toEqual({ refused: 'servicos' })
    })

    it('comes on, said on the bar and on the summary’s Onde line, for a draft that asked it', () => {
      render(
        <NewSession
          options={{ ...OPTIONS, services: OFFERED }}
          draft={{
            fields: { attendees: ['bruno'], onlyOurs: { services: [8] } },
            reading: null,
          }}
        />,
      )
      expect(chip()).toHaveProperty('checked', true)
      expect(night()).toContain('só no que vocês têm')
      expect(
        screen.getByRole('button', { name: /^Onde: só em Netflix/ }),
      ).toBeTruthy()
      expect(
        screen.getByRole('checkbox', { name: 'Netflix', hidden: true }),
      ).toHaveProperty('checked', true)
    })
  })
}
