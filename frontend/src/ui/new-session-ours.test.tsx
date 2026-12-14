// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { goTo, night, OPTIONS, posted } from './new-session.fixture'
import { OFFERED } from './only-ours.fixture'
import { REQUEST_STEPS } from './request-step-events'
import { SESSIONS } from './session-actions'
import { anyWhere, chip, WITH_CASA } from './new-session-ours.fixture'

afterEach(cleanup)

{
  describe('Só o que temos (#500)', () => {
    it('from a Casa with services, names them and leaves them to the Casa', async () => {
      render(
        <NewSession
          options={WITH_CASA}
          draft={{
            fields: { attendees: ['bruno'], household: 'casa-do-bruno' },
            reading: null,
          }}
        />,
      )
      const form = screen.getByRole('form', { name: SESSIONS.form.label })
      const user = userEvent.setup({ delay: null })
      await goTo(user, 'onde')
      // The step opens on Tanto faz, the Casa's services under Só o que
      // temos (#1581).
      expect(anyWhere()).toHaveProperty('checked', true)
      const line = () => screen.getByText('Netflix e Max, da Casa do Bruno')
      expect(line().closest('[hidden]')).not.toBeNull()
      await user.click(chip())
      expect(line().closest('[hidden]')).toBeNull()
      expect(posted(form as HTMLFormElement)).toMatchObject({
        ok: { household: 'casa-do-bruno', onlyOurs: {} },
      })
      await goTo(user, 'resumo')
      expect(night()).toContain('só no que vocês têm')
    })
  })

  describe('Só o que temos (#500), second part', () => {
    it('with no Casa, posts the services marked for this Session', async () => {
      render(<NewSession options={{ ...OPTIONS, services: OFFERED }} />)
      const form = screen.getByRole('form', { name: SESSIONS.form.label })
      const user = userEvent.setup({ delay: null })
      // Onde assistir is a step (#1480).
      await goTo(user, 'onde')
      // Nothing to mark on Tanto faz, and nothing asked (#1581).
      expect(anyWhere()).toHaveProperty('checked', true)
      expect(screen.queryByRole('checkbox', { name: 'Globoplay' })).toBeNull()
      expect(
        screen.queryByRole('group', { name: REQUEST_STEPS.gallery.offers }),
      ).toBeNull()
      expect(
        (posted(form as HTMLFormElement) as { ok: { onlyOurs?: unknown } }).ok
          .onlyOurs,
      ).toBeUndefined()
      await user.click(chip())
      await user.click(screen.getByRole('checkbox', { name: 'Globoplay' }))
      await user.click(screen.getByRole('checkbox', { name: 'MUBI' }))
      expect(posted(form as HTMLFormElement)).toMatchObject({
        ok: { onlyOurs: { services: [307, 11] } },
      })
      // Back on Tanto faz: no Só o que temos, and the offer types go off.
      await user.click(
        screen.getByRole('checkbox', {
          name: REQUEST_STEPS.gallery.offerNames.aluguel,
        }),
      )
      await user.click(anyWhere())
      const ok = (
        posted(form as HTMLFormElement) as { ok: Record<string, unknown> }
      ).ok
      expect(ok.onlyOurs).toBeUndefined()
      expect(ok.filters).toBeUndefined()
      await goTo(user, 'resumo')
      expect(
        screen.getByRole('button', { name: /^Onde: Tanto faz\./u }),
      ).toBeTruthy()
    })
  })
}
