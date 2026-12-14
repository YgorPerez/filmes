// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import {
  cleanup,
  render,
  screen,
  within,
  fireEvent,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { NewSession } from './new-session'
import {
  call,
  copy,
  DRAFT,
  goTo,
  night,
  notice,
  onSheet,
  OPTIONS,
  posted,
  show,
  showDraft,
  type RequestOptions,
  NOTE,
  openAdjust,
} from './new-session.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { ONLY_OURS } from './only-ours-open'
import { OFFERED } from './only-ours.fixture'
import { REQUEST_STEPS } from './request-step-events'
import { SESSIONS } from './session-actions'
import { ADJUST } from './request-limits'
import { DJ_PANEL } from './dj-panel-moods'
import { LIST_FILTERS } from './list-filter-groups'

afterEach(cleanup)

{
  // The "Nova Sessão" form's bar by Recomendar, a Casa, "Mais alguém?" and
  // today's open Session, apart from `new-session.test.tsx` to keep each file under its
  // time.

  describe('the bar by Recomendar (#272)', () => {
    it('says every Restrição as the Cartaz’s label does (#1103)', async () => {
      showDraft(DRAFT)
      const bar = screen
        .getAllByText(/nada lento/u)
        .find((el) => el.closest('[data-action-bar]')) as HTMLElement
      expect(bar.textContent).toBe(
        'Para Iara · leve · até 2h · parecidos com tt9001904 · nada lento · nada violento · nada triste · com criança de 7 anos · entre 1990 e 1999 · idioma original: pt · sem “aranha” · lista de 3 · pelo gosto de uma Pessoa',
      )
      const user = userEvent.setup({ delay: null })
      await onSheet(user, [
        ['pra rir', 2],
        ['tenso', 2],
      ])
      expect(bar.textContent).toContain(
        'parecidos com tt9001904 · nada pra rir nem tenso · nada lento',
      )
      // "Só filmes que ninguém viu" is the default: the bar says it off
      // (#996). It is the Limites step's first chip (#1505).
      await goTo(user, 'limites')
      await user.click(screen.getByRole('checkbox', { name: copy.unseen }))
      await goTo(user, 'resumo')
      expect(night().join(' · ')).toContain('nada triste · já vistos também')
    })

    it('says só de a Clima (#444)', async () => {
      const { user } = show()
      await onSheet(user, [['tenso', 1]])
      await user.click(
        screen.getByRole('switch', {
          name: REQUEST_STEPS.clima.only,
          hidden: true,
        }),
      )
      await goTo(user, 'resumo')
      const bar = screen
        .getAllByText(/só tenso/u)
        .find((el) => el.closest('[data-action-bar]'))
      expect(bar?.textContent).toContain('só tenso')
    })

    it('says só das listas (#504)', async () => {
      const { user } = show()
      // In the Limites step (#1531).
      await goTo(user, 'limites')
      await user.click(
        screen.getByRole('checkbox', { name: copy.watchlistOnly }),
      )
      await goTo(user, 'resumo')
      expect(night()).toContain('só das listas')
    })
  })

  describe('the bar by Recomendar (#272), the Restrições', () => {
    it('carries unseen: false with "Só filmes que ninguém viu" unchecked, and a second tap turns it back on (#1505)', async () => {
      const { user, form } = show()
      await goTo(user, 'limites')
      const chip = screen.getByRole('checkbox', { name: copy.unseen })
      expect((chip as HTMLInputElement).checked).toBe(true)
      expect(posted(form)).not.toMatchObject({ ok: { unseen: false } })
      await user.click(chip)
      expect(posted(form)).toMatchObject({ ok: { unseen: false } })
      // No "Tanto faz" on the step (#1579): a second tap.
      expect(
        within(
          document.getElementById('passo-limites') as HTMLElement,
        ).queryByRole('button', { name: REQUEST_STEPS.any }),
      ).toBeNull()
      await user.click(chip)
      expect((chip as HTMLInputElement).checked).toBe(true)
      expect(posted(form)).not.toMatchObject({ ok: { unseen: false } })
    })

    it('says the minimum duration, alone and with the maximum (#540)', async () => {
      const { user, form } = show()
      // Under the maximum, in the Tempo step (#1505).
      await goTo(user, 'tempo')
      await user.type(
        screen.getByLabelText(copy.minDuration, { exact: false }),
        '90',
      )
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · pelo menos 1h30`)).toBeTruthy()
      await goTo(user, 'tempo')
      await user.type(
        screen.getByLabelText(copy.duration, { exact: false }),
        '120',
      )
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · de 1h30 a 2h`)).toBeTruthy()
      expect(posted(form)).toMatchObject({
        ok: { minDuration: 90, maxDuration: 120 },
      })
    })
  })

  describe('the bar by Recomendar (#272), the Restrições, second part', () => {
    it('fills the maximum from a chip, with no typing (#1043)', async () => {
      const { user, form } = show()
      await goTo(user, 'tempo')
      const chips = screen.getByRole('group', { name: copy.time })
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(
        (
          screen.getByLabelText(copy.duration, {
            exact: false,
          }) as HTMLInputElement
        ).value,
      ).toBe('2h')
      expect(
        within(chips)
          .getByRole('button', { name: '2h' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 120 } })
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · até 2h`)).toBeTruthy()
      await goTo(user, 'tempo')
      // No "Tanto faz" (#1579): a second tap on the chip takes the time out.
      expect(
        within(
          document.getElementById('passo-tempo') as HTMLElement,
        ).queryByRole('button', { name: /tanto faz/iu }),
      ).toBeNull()
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(
        within(chips)
          .getByRole('button', { name: '2h' })
          .getAttribute('aria-pressed'),
      ).toBe('false')
      await goTo(user, 'resumo')
      expect(screen.getByText(copy.alone, { exact: true })).toBeTruthy()
      // The minimum is in the Tempo step, out of Ajustar (#1505).
      const minimum = screen.getByLabelText(copy.minDuration, { exact: false })
      expect(minimum.closest('dialog')).toBeNull()
      expect(minimum.closest('#passo-tempo')).toBeTruthy()
    })
  })

  describe('the bar by Recomendar (#272), the Restrições, third part', () => {
    it('opens the minutes field in place from "outra" (#1157)', async () => {
      const { user, form } = show()
      await goTo(user, 'tempo')
      const chips = screen.getByRole('group', { name: copy.time })
      const field = () =>
        screen.getByLabelText(copy.durationOther, {
          exact: false,
        }) as HTMLInputElement
      expect(field().closest('[hidden]')).toBeTruthy()
      await user.click(
        within(chips).getByRole('button', { name: copy.durationOtherChip }),
      )
      expect(field().closest('[hidden]')).toBeNull()
      expect(document.activeElement).toBe(field())
      await user.type(field(), '1h40')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 100 } })
      // "outra" says the time as the bar does (#1353).
      expect(
        within(chips)
          .getByRole('button', { name: '1h40' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      // The field says the time as the chips do (#1424).
      expect(field().value).toBe('1h40')
      await user.clear(field())
      await user.type(field(), '100')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 100 } })
      // A chip's time closes it again.
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(field().closest('[hidden]')).toBeTruthy()
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 120 } })
    })

    it('comes with the field open for a time no chip says', () => {
      showDraft({
        fields: { attendees: ['bruno'], maxDuration: 110 },
        reading: null,
      })
      expect(
        screen
          .getByRole('button', { name: '1h50', hidden: true })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        screen.getByLabelText(copy.durationOther, { exact: false }),
      ).toHaveProperty('value', '1h50')
    })

    it('says a child with no age, and names an included genre (#1040, #1239)', async () => {
      showDraft({ fields: { attendees: ['bruno'], child: 0 }, reading: null })
      const user = userEvent.setup({ delay: null })
      await onSheet(user, [['Drama', 1]])
      expect(
        screen.getByText(`${copy.alone} · com criança · Drama`),
      ).toBeTruthy()
    })
  })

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

{
  // The Nova Sessão form's Painel and its Climas, and reading a sentence
  // (“Ler”), split from `new-session.test.tsx` to keep each file under its
  // time ceiling.

  const slider = () =>
    screen.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
      hidden: true,
    })

  // the Nova Sessão form, its Painel:
  it('posts the step the Dono moved a slider to', () => {
    const { form } = show()
    fireEvent.change(slider(), { target: { value: '4' } })
    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: [],
        panel: { popularity: 4 },
      },
    })
  })

  it('reads each step by its label, the default marked, and never a number (#933)', () => {
    show()
    expect(slider().getAttribute('aria-valuetext')).toBe(
      `Tanto faz, ${DJ_PANEL.defaultStep}`,
    )
    fireEvent.change(slider(), { target: { value: '5' } })
    expect(slider().getAttribute('aria-valuetext')).toBe('Bem desconhecido')
    const panel = slider().closest('section')
    expect(panel?.textContent).toContain(DJ_PANEL.title)
    expect(panel?.textContent).not.toMatch(/[+−]\d/u)
  })

  it('names each slider by its régua and inks the track from the default, not the left (#971)', () => {
    show()
    const fill = () => [
      slider().style.getPropertyValue('--fill-from'),
      slider().style.getPropertyValue('--fill-to'),
    ]
    expect(fill()).toEqual(['0.5', '0.5'])
    fireEvent.change(slider(), { target: { value: '1' } })
    expect(fill()).toEqual(['0', '0.5'])
    fireEvent.change(slider(), { target: { value: '5' } })
    expect(fill()).toEqual(['0.5', '1'])
  })

  it('puts the Climas on the page, and names them and the Painel on the bar (#933, #1166)', async () => {
    const { user } = show()
    fireEvent.change(slider(), { target: { value: '4' } })
    await goTo(user, 'clima')
    await user.click(screen.getByRole('button', { name: /^leve/u }))
    await goTo(user, 'resumo')
    expect(night()).toEqual([copy.alone, 'leve', 'Desconhecido'])
  })

  it('has one list of Climas, three states each, and “Só esses climas” (#1580)', async () => {
    const { user, form } = show()
    await goTo(user, 'clima')
    const chip = (mood: string) =>
      screen.getByRole('button', {
        name: new RegExp(`^(nada de )?${mood}`, 'u'),
      })
    const only = () =>
      screen.queryByRole('switch', { name: REQUEST_STEPS.clima.only })
    // One list: no "Só de um Clima, ou nada de um" any more.
    expect(
      screen.queryByRole('region', { name: LIST_FILTERS.sessionMoods }),
    ).toBeNull()
    expect(only()).toBeNull()
    // A tap puxa.
    await user.click(chip('leve'))
    expect(chip('leve').dataset.state).toBe('include')
    expect(posted(form)).toMatchObject({ ok: { moods: ['leve'] } })
    expect(posted(form)).not.toMatchObject({
      ok: { onlyMoods: expect.anything() },
    })
    // The switch shows once a Clima puxa, off; on, the Climas are Só de.
    expect(only()?.getAttribute('aria-checked')).toBe('false')
    await user.click(only() as HTMLElement)
    await user.click(chip('pra rir'))
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve', 'pra rir'], onlyMoods: ['leve', 'pra rir'] },
    })
    await goTo(user, 'resumo')
    expect(
      screen.getByRole('button', { name: /^Clima: só leve e pra rir\./u }),
    ).toBeTruthy()
    // A second tap is nada de, a third back to normal.
    await goTo(user, 'clima')
    await user.click(chip('pra rir'))
    expect(chip('pra rir').dataset.state).toBe('exclude')
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve'], onlyMoods: ['leve'], noMoods: ['pra rir'] },
    })
    await user.click(chip('pra rir'))
    expect(chip('pra rir').dataset.state).toBe('none')
    // No Clima puxando: the switch goes, and with it the Só de.
    await user.click(chip('leve'))
    expect(only()).toBeNull()
    const ok = (posted(form) as { ok: Record<string, unknown> }).ok
    expect(ok.onlyMoods).toBeUndefined()
    expect(ok.noMoods).toEqual(['leve'])
  })

  it('turns the switch on for a draft’s Só de, its Climas puxando (#1580)', () => {
    const form = showDraft(
      {
        fields: {
          attendees: ['bruno'],
          moods: ['leve'],
          onlyMoods: ['pra rir'],
        },
        reading: null,
      },
      undefined,
      'clima',
    )
    expect(
      screen
        .getByRole('switch', { name: REQUEST_STEPS.clima.only })
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      screen.getByRole('button', { name: /^pra rir/u }).dataset.state,
    ).toBe('include')
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve', 'pra rir'], onlyMoods: ['pra rir'] },
    })
  })

  it('has no chip for conhecido or desconhecido, the slider’s steps (#933)', () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], moods: ['desconhecido'] },
          reading: null,
        }}
      />,
    )
    for (const mood of ['conhecido', 'desconhecido']) {
      expect(screen.queryByRole('checkbox', { name: mood })).toBeNull()
      expect(screen.queryByRole('button', { name: mood })).toBeNull()
    }
    expect(slider()).toHaveProperty('value', '4')
  })

  it('starts at the step a Clima of the draft names, and at the draft’s panel', () => {
    let form = showDraft({
      ...DRAFT,
      fields: { attendees: ['bruno'], moods: ['leve', 'desconhecido'] },
    })
    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: ['leve'],
        panel: { popularity: 4 },
      },
    })
    cleanup()
    form = showDraft({
      ...DRAFT,
      fields: { attendees: ['bruno'], panel: { popularity: 1 } },
    })
    expect(posted(form)).toMatchObject({ ok: { panel: { popularity: 1 } } })
  })

  describe('reading a sentence (“Ler”)', () => {
    it('comes back with every field “Ler” left, and the sentence kept', () => {
      const form = showDraft(DRAFT)
      expect(posted(form)).toEqual({ ok: DRAFT.fields })
    })

    it('checks exactly the Presentes it left, the Dono too only if there', () => {
      const form = showDraft({
        ...DRAFT,
        fields: { attendees: ['quim'], rule: 'default' },
      })
      expect(posted(form)).toEqual({
        ok: { attendees: ['quim'], rule: 'default', moods: [] },
      })
    })

    it('keeps the form’s defaults for a field it did not leave', () => {
      const form = showDraft({ ...DRAFT, fields: { request: 'pipoca' } })
      expect(posted(form)).toEqual({
        ok: {
          attendees: ['bruno'],
          rule: 'default',
          moods: [],
          request: 'pipoca',
        },
      })
    })
  })

  describe('the form “Ler” filled', () => {
    it('adds the films “Usar” took since to the ones it left, and keeps its note', () => {
      const form = showDraft(
        { ...DRAFT, fields: { similar: ['tt9001904'] } },
        'tt9001904,tt9000101',
      )
      expect(posted(form)).toMatchObject({
        ok: { similar: ['tt9001904', 'tt9000101'] },
      })
      const search = new FormData(form)
      expect([search.get('parecido'), search.get('nota')]).toEqual([
        'tt9001904,tt9000101',
        NOTE,
      ])
    })
  })

  describe('a chip that fills the steps (#1504)', () => {
    it('stays on its step and says what filled them, with no “Tanto faz” on Quem', () => {
      showDraft(
        { ...DRAFT, filled: { by: 'household', name: 'Casa do Bruno' } },
        undefined,
        'quem',
      )
      const quem = within(document.getElementById('passo-quem') as HTMLElement)
      expect(document.getElementById('passo-quem')?.hidden).toBe(false)
      expect(
        quem.getByText(REQUEST_STEPS.filled.household('Casa do Bruno')),
      ).toBeTruthy()
      expect(quem.queryByRole('button', { name: REQUEST_STEPS.any })).toBeNull()
    })
  })

  describe('the form “Ler” filled, unclear titles and nothing understood', () => {
    it('lists the films of an unclear title, each with “Usar”', async () => {
      const form = showDraft(
        {
          fields: { similar: ['tt9000101'] },
          reading: {
            understood: [],
            notUnderstood: [],
            ambiguities: [
              {
                field: 'similar',
                words: 'Reprise',
                candidates: [
                  { id: 'tt9012601', label: 'Reprise (2011)' },
                  { id: 'tt9012602', label: 'Reprise (2004)' },
                ],
              },
            ],
          },
        },
        undefined,
        // "Ler" comes back on the step it was tapped on (#1504).
        'quem',
      )
      expect(
        screen.getByText(copy.reading.similarAmbiguous('Reprise')),
      ).toBeTruthy()
      expect(notice().textContent).not.toContain('Reprise')
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Usar Reprise (2004)' }))
      expect(new FormData(form).get('parecido')).toBe('tt9000101,tt9012602')
    })

    it('says when it understood nothing', () => {
      showDraft(
        {
          fields: {},
          reading: {
            understood: [],
            notUnderstood: ['pipoca'],
            ambiguities: [],
          },
        },
        undefined,
        'quem',
      )
      const said = notice().textContent
      expect(said).toContain(copy.reading.nothing)
      expect(said).toContain(copy.reading.notUnderstood(['pipoca']))
    })
  })
}

{
  // The "Nova Sessão" form as the Dono fills it: what it posts is what the
  // server reads (`parseSessionRequest`, the same reader the route uses).
  // Here stay the cases no story plays: the Restrições and the drafts a
  // story does not set up. The twelve steps of #1531 are in
  // `new-session-steps.test`. What the form shows and posts as it opens is in `new-session.stories`.

  describe('the Nova Sessão form, what it posts', () => {
    it('asks for Séries de TV with the Série toggle (#512)', async () => {
      const { user, form } = show()
      await goTo(user, 'tipo')
      const kinds = screen.getByRole('radiogroup', { name: copy.kind })
      expect(
        within(kinds).getByRole<HTMLInputElement>('radio', {
          name: copy.kinds.filme,
        }).checked,
      ).toBe(true)
      // Two choices and nothing under them (#1579).
      expect(within(kinds).getAllByRole('radio')).toHaveLength(2)
      expect(
        within(
          document.getElementById('passo-tipo') as HTMLElement,
        ).queryByRole('button', { name: REQUEST_STEPS.any }),
      ).toBeNull()

      await user.click(
        within(kinds).getByRole('radio', { name: copy.kinds.serie }),
      )

      expect(posted(form)).toEqual({
        ok: { attendees: ['bruno'], rule: 'default', moods: [], kind: 'show' },
      })
    })
  })

  describe('the Nova Sessão form, what it posts, second part', () => {
    it('posts the Presentes, the Regra, the Climas and every Restrição', async () => {
      const { user, form } = show()
      await call(user, 'Iara')
      await openAdjust(user)
      await user.click(
        screen.getByRole('radio', { name: copy.rules.de, hidden: true }),
      )
      await user.selectOptions(
        screen.getByRole('combobox', { name: /^De quem/, hidden: true }),
        'iara',
      )
      await user.click(
        screen.getByRole('button', { name: /^pra rir/u, hidden: true }),
      )
      await user.type(screen.getByLabelText(copy.count, { exact: false }), '3')
      await user.type(
        screen.getByLabelText(copy.words, { exact: false }),
        'só nós',
      )
      await user.type(
        screen.getByLabelText(copy.duration, { exact: false }),
        '100',
      )
      await user.type(
        screen.getByLabelText(copy.since, { exact: false }),
        '1980',
      )
      await user.type(
        screen.getByLabelText(copy.until, { exact: false }),
        '2000',
      )
      await user.type(
        screen.getByLabelText(copy.triggers, { exact: false }),
        'animal morre',
      )
      // On by default (#996): a tap turns it off, in the Limites step
      // (#1505).
      await user.click(
        screen.getByRole('checkbox', { name: copy.unseen, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noSlow, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noViolence, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noSad, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', {
          name: copy.watchlistOnly,
          hidden: true,
        }),
      )
      await user.selectOptions(screen.getByLabelText(copy.minRating), '8')
      await user.selectOptions(screen.getByLabelText(copy.minVotes), '100000')
      await user.click(
        screen.getByRole('radio', {
          name: copy.seriesOrders.todos,
          hidden: true,
        }),
      )

      expect(posted(form)).toEqual({
        ok: {
          attendees: ['bruno', 'iara'],
          rule: 'by',
          by: 'iara',
          moods: ['pra rir'],
          count: 3,
          request: 'só nós',
          maxDuration: 100,
          since: 1980,
          until: 2000,
          triggers: ['animal morre'],
          unseen: false,
          noSlow: true,
          noViolence: true,
          noSad: true,
          minRating: 8,
          minVotes: 100000,
          watchlistOnly: true,
          seriesOrder: 'all',
        },
      })
    })
  })

  describe('the Nova Sessão form, what it posts, third part', () => {
    it('offers the Nota mínima from 7,5 to 9,5 and says it on the bar', async () => {
      const { user } = show()
      await goTo(user, 'limites')
      const select = screen.getByLabelText(copy.minRating)
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual([copy.minRatingNone, '7,5+', '8+', '8,5+', '9+', '9,5+'])

      await user.selectOptions(select, '8.5')

      // On the bar and on the summary's Limites line (#1480).
      await goTo(user, 'resumo')
      expect(night()).toContain('nota 8,5+')
      expect(
        screen.getByRole('button', { name: /^Limites: .*nota 8,5\+/ }),
      ).toBeTruthy()
    })
  })

  describe('the Nova Sessão form, what it posts, fourth part', () => {
    it('takes decades in or out, the Galeria’s three-state chips, and three taps back to normal (#1506, #1556, #1579)', async () => {
      const { user, form } = show()
      // In Gênero e época (#1531), out of the Limites.
      await goTo(user, 'genero')
      const box = document.getElementById('passo-genero') as HTMLElement
      const step = within(box)
      const chip = (name: string) =>
        step.getByRole('button', { name: new RegExp(`^${name}(?![0-9])`, 'u') })
      // No "Tanto faz" on the step (#1579).
      expect(step.queryByRole('button', { name: REQUEST_STEPS.any })).toBeNull()

      await user.click(chip('anos 80'))
      await user.click(chip('anos 90'))
      // A second tap excludes, as in Explorar's Mais filtros.
      await user.click(chip('anos 2000'))
      await user.click(chip('anos 2000'))
      expect(chip('anos 2000').getAttribute('data-state')).toBe('exclude')
      expect(posted(form)).toMatchObject({
        ok: {
          filters: {
            include: { decades: [1980, 1990] },
            exclude: { decades: [2000] },
          },
        },
      })
      await goTo(user, 'resumo')
      expect(
        screen.getByRole('button', {
          name: /^Gênero: anos 80 e 90 · sem anos 2000/,
        }),
      ).toBeTruthy()

      // A year typed clears the decades; a decade chosen clears the years.
      await goTo(user, 'genero')
      await user.type(step.getByLabelText(copy.since, { exact: false }), '1975')
      expect(chip('anos 80').getAttribute('data-state')).toBe('none')
      expect(posted(form)).toMatchObject({ ok: { since: 1975 } })
      expect(
        (posted(form) as { ok: { filters?: unknown } }).ok.filters,
      ).toBeUndefined()
      await user.click(chip('anos 70'))
      expect(
        (step.getByLabelText(copy.since, { exact: false }) as HTMLInputElement)
          .value,
      ).toBe('')
      expect(posted(form)).toMatchObject({
        ok: { filters: { include: { decades: [1970] } } },
      })

      // Three taps bring a chip back to normal.
      await user.click(chip('Drama'))
      for (const name of ['Drama', 'Drama', 'anos 70', 'anos 70'])
        await user.click(chip(name))
      expect(
        (posted(form) as { ok: { filters?: unknown } }).ok.filters,
      ).toBeUndefined()
    })
  })

  describe('the Nova Sessão form, what it posts, fifth part', () => {
    it('comes open with a Nota mínima or votes asked, and keeps an odd vote count', () => {
      render(
        <NewSession
          options={OPTIONS}
          draft={{
            fields: {
              attendees: ['bruno'],
              moods: [],
              minRating: 9,
              minVotes: 2500,
            },
            reading: null,
          }}
        />,
      )
      expect(screen.getByLabelText(copy.minRating)).toHaveProperty('value', '9')
      expect(screen.getByLabelText(copy.minVotes)).toHaveProperty(
        'value',
        '2500',
      )
    })
  })
}
