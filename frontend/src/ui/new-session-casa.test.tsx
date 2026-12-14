// @vitest-environment happy-dom
// The "Nova Sessão" form's bar by Recomendar, a Casa, "Mais alguém?" and
// today's open Session, apart from `new-session.test.tsx` to keep each file under its
// time.
import '#/ui/mutation.fixture'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
} from './new-session.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { ONLY_OURS } from './only-ours.copy'
import { OFFERED } from './only-ours.fixture'
import { REQUEST_STEPS } from './request-steps.copy'
import { SESSIONS } from './sessions.copy'

afterEach(cleanup)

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
    await user.click(screen.getByRole('checkbox', { name: copy.watchlistOnly }))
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
      within(document.getElementById('passo-tempo') as HTMLElement).queryByRole(
        'button',
        { name: /tanto faz/iu },
      ),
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
    expect(screen.getByText(`${copy.alone} · com criança · Drama`)).toBeTruthy()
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
    expect(screen.queryByRole('button', { name: REQUEST_STEPS.now })).toBeNull()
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
      await user.click(screen.getByRole('button', { name: REQUEST_STEPS.now }))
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
    expect(screen.getByRole('button', { name: REQUEST_STEPS.now })).toBeTruthy()
  })
})
