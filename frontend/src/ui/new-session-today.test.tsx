// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { NewSession } from './new-session'
import { call, copy, notice, OPTIONS } from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'

afterEach(cleanup)

{
  describe('“Mais alguém?” (#971)', () => {
    it('says who came in, checked, when the form comes back with her', () => {
      render(
        <NewSession
          options={OPTIONS}
          draft={{ fields: { attendees: ['bruno', 'quim'] }, reading: null }}
          added={{ person: 'quim' }}
        />,
      )
      expect(notice().textContent).toBe(copy.addPerson.added('Quim'))
      expect(screen.getByRole('checkbox', { name: 'Quim' })).toHaveProperty(
        'checked',
        true,
      )
    })
  })

  describe('today’s open Session (#548)', () => {
    const TODAY = {
      id: '2026-11-20-iara',
      openedAt: '2026-11-20T23:05:00.000Z',
      attendees: [
        { person: 'bruno', name: 'Bruno', owner: true },
        { person: 'iara', name: 'Iara', owner: false },
      ],
    }

    it('asks to continue in it or open another only once the Dono presses Recomendar (#933)', async () => {
      render(<NewSession options={{ ...OPTIONS, today: TODAY }} />)
      const user = userEvent.setup({ delay: null })
      await call(user, 'Iara')
      expect(screen.queryByText(copy.today(['Iara'], '20h05'))).toBeNull()
      expect(screen.queryByRole('button', { name: copy.another })).toBeNull()
      await user.click(screen.getByRole('button', { name: REQUEST_STEPS.now }))
      expect(screen.getByRole('alert').textContent).toContain(
        copy.today(['Iara'], '20h05'),
      )
      const go = screen.getByRole('button', { name: copy.continueToday })
      expect(go.getAttribute('name')).toBe('continuar')
      expect(go.getAttribute('value')).toBe(TODAY.id)
      // "Abrir outra" is no submit of its own: it sends the form pressed.
      expect(
        screen.getByRole('button', { name: copy.another }).getAttribute('type'),
      ).toBe('button')
      expect(
        screen.queryByRole('button', { name: REQUEST_STEPS.now }),
      ).toBeNull()
    })

    it('adds a Pessoa with Enter in “Mais alguém?”, asking nothing about it (#971)', async () => {
      const sent = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
      vi.stubGlobal('fetch', sent)
      try {
        render(<NewSession options={{ ...OPTIONS, today: TODAY }} />)
        const user = userEvent.setup({ delay: null })
        await call(user, copy.others.create)
        await user.type(
          screen.getByRole('textbox', {
            name: new RegExp(copy.addPerson.label),
          }),
          'Rosa{Enter}',
        )
        expect(screen.queryByText(copy.today(['Iara'], '20h05'))).toBeNull()
        const body = sent.mock.calls[0]?.[1]?.body as FormData
        expect(body.get('pessoa-nova')).toBe('Rosa')
        expect(body.get('tecla')).toBe('enter')
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('asks nothing when the Presentes share only the Dono with it: Recomendar opens another (#1117)', async () => {
      const sent = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
      vi.stubGlobal('fetch', sent)
      try {
        render(<NewSession options={{ ...OPTIONS, today: TODAY }} />)
        const user = userEvent.setup({ delay: null })
        await call(user, 'Quim')
        await user.click(
          screen.getByRole('button', { name: REQUEST_STEPS.now }),
        )
        expect(screen.queryByText(copy.today(['Iara'], '20h05'))).toBeNull()
        expect(
          screen.queryByRole('button', { name: copy.continueToday }),
        ).toBeNull()
        expect(sent).toHaveBeenCalledOnce()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('offers nothing with no open Session of today', () => {
      render(<NewSession options={OPTIONS} />)
      expect(
        screen.queryByRole('button', { name: copy.continueToday }),
      ).toBeNull()
      expect(
        screen.getByRole('button', { name: REQUEST_STEPS.now }),
      ).toBeTruthy()
    })
  })
}
