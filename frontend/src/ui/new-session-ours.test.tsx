// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { NewSession } from './new-session'
import {
  call,
  copy,
  goTo,
  night,
  notice,
  OPTIONS,
  posted,
  show,
  type RequestOptions,
} from './new-session.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { ONLY_OURS } from './only-ours-open'
import { OFFERED } from './only-ours.fixture'
import { REQUEST_STEPS } from './request-step-events'
import { SESSIONS } from './session-actions'
import { ADJUST } from './request-limits'

afterEach(cleanup)

{
  const CASA = {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    members: ['bruno', 'iara'],
    memberNames: ['Bruno', 'Iara'],
    defaults: {},
    services: [OFFERED[0]!, OFFERED[3]!],
  }
  const WITH_CASA: RequestOptions = {
    ...OPTIONS,
    households: [CASA],
    services: OFFERED,
  }
  const chip = () =>
    screen.getByRole('radio', { name: 'Só o que temos', hidden: true })
  const anyWhere = () =>
    within(
      screen.getByRole('radiogroup', { name: ONLY_OURS.where, hidden: true }),
    ).getByRole('radio', { name: 'Tanto faz', hidden: true })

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
