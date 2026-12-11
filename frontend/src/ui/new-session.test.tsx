// @vitest-environment happy-dom
// The "Nova Sessão" form as the Dono fills it: what it posts is what the
// server reads (`parseSessionRequest`, the same reader the route uses).
// Here stay the cases no story plays: the form filled through "Ajustar"
// (its count is a mocked server function, and its filters come from options
// no story has), the Painel's slider, and the drafts a story does not set
// up. What the form shows and posts as it opens is in `new-session.stories`.
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { readSessionFilterCount } from '#/content/sessions'
import { ADJUST } from './adjust.copy'
import { DJ_PANEL } from './dj-panel.copy'
import { NewSession } from './new-session'
import { REQUEST_STEPS } from './request-steps.copy'

import {
  adjustCount,
  call,
  copy,
  goTo,
  DRAFT,
  night,
  openAdjust,
  OPTIONS,
  posted,
  sheet,
  show,
  showDraft,
} from './new-session.fixture'

vi.mock('#/content/sessions', () => ({
  readSessionFilterCount: vi.fn<() => Promise<number>>(async () => 12),
}))

afterEach(cleanup)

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

    await user.click(
      within(kinds).getByRole('radio', { name: copy.kinds.serie }),
    )

    expect(posted(form)).toEqual({
      ok: { attendees: ['bruno'], rule: 'default', moods: [], kind: 'show' },
    })
  })

  it('posts the Presentes, the Regra, the Climas and every Restrição', async () => {
    const { user, form } = show()
    await call(user, 'Iara')
    await openAdjust(user)
    await user.click(screen.getByRole('radio', { name: copy.rules.de }))
    await user.selectOptions(
      screen.getByRole('combobox', { name: /^De quem/ }),
      'iara',
    )
    await user.click(
      screen.getByRole('checkbox', { name: 'pra rir', hidden: true }),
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
    await user.type(screen.getByLabelText(copy.since, { exact: false }), '1980')
    await user.type(screen.getByLabelText(copy.until, { exact: false }), '2000')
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
      screen.getByRole('checkbox', { name: copy.watchlistOnly, hidden: true }),
    )
    await user.selectOptions(screen.getByLabelText(copy.minRating), '8')
    await user.selectOptions(screen.getByLabelText(copy.minVotes), '100000')
    await user.click(
      screen.getByRole('radio', { name: copy.seriesOrders.todos }),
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

    // On the bar and on the summary's Limites line, not on "Ajustar":
    // it is a step's (#1480).
    await goTo(user, 'resumo')
    expect(night()).toContain('nota 8,5+')
    expect(adjustCount()).toBe(0)
    expect(
      screen.getByRole('button', { name: /^Limites: nota 8,5\+/ }),
    ).toBeTruthy()
  })

  it('takes any number of decades, with the group’s own Tanto faz (#1506)', async () => {
    const { user, form } = show()
    await goTo(user, 'limites')
    const step = within(document.getElementById('passo-limites') as HTMLElement)
    const chip = (name: string) => step.getByRole('button', { name })
    const any = () =>
      within(
        step.getByRole('group', { name: REQUEST_STEPS.decades }),
      ).getByRole('button', { name: REQUEST_STEPS.any })
    expect(any().getAttribute('aria-pressed')).toBe('true')

    await user.click(chip('anos 80'))
    await user.click(chip('anos 90'))
    expect(any().getAttribute('aria-pressed')).toBe('false')
    expect(posted(form)).toMatchObject({
      ok: { filters: { include: { decades: [1980, 1990] } } },
    })
    await goTo(user, 'resumo')
    expect(
      screen.getByRole('button', { name: /^Limites: anos 80 e 90/ }),
    ).toBeTruthy()

    // The last one off turns Tanto faz back on.
    await goTo(user, 'limites')
    await user.click(chip('anos 80'))
    await user.click(chip('anos 90'))
    expect(any().getAttribute('aria-pressed')).toBe('true')

    // A year typed clears the decades; a decade chosen clears the years.
    await user.click(chip('anos 2000'))
    await user.type(step.getByLabelText(copy.since, { exact: false }), '1975')
    expect(chip('anos 2000').getAttribute('aria-pressed')).toBe('false')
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

    // Tanto faz clears them.
    await user.click(any())
    expect(
      (posted(form) as { ok: { filters?: unknown } }).ok.filters,
    ).toBeUndefined()
  })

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
    expect(screen.getByLabelText(copy.minVotes)).toHaveProperty('value', '2500')
  })
})

describe('“Ajustar” (#1157)', () => {
  const open = () => screen.queryByRole('dialog', { name: ADJUST.title })

  it('stays shut, with no count, for a draft that set nothing in it', () => {
    showDraft({
      ...DRAFT,
      fields: {
        attendees: ['bruno', 'iara'],
        moods: ['leve'],
        rule: 'default',
      },
    })
    expect(open()).toBeNull()
    expect(adjustCount()).toBe(0)
  })

  it('counts what a draft set in it, and the bar names it: a limit, the Regra, the Série', () => {
    showDraft(DRAFT)
    expect(open()).toBeNull()
    // Only what the sheet holds: the steps hold the limits, the triggers
    // and the Parecido (#1480, #1505).
    expect(adjustCount()).toBe(3)
    expect(night().slice(3)).toEqual([
      'parecidos com tt9001904',
      'nada lento',
      'nada violento',
      'nada triste',
      'com criança de 7 anos',
      'entre 1990 e 1999',
      'idioma original: pt',
      'sem “aranha”',
      'lista de 3',
      'pelo gosto de uma Pessoa',
    ])
    cleanup()
    showDraft({ ...DRAFT, fields: { seriesOrder: 'all' } })
    expect(adjustCount()).toBe(1)
    expect(night()).toEqual([copy.alone, ADJUST.seriesOrders.todos])
    cleanup()
    showDraft({ ...DRAFT, fields: { watchlistOnly: true } })
    expect(night()).toEqual([copy.alone, 'só das listas'])
    expect(
      screen.getByRole('checkbox', { name: copy.watchlistOnly, hidden: true }),
    ).toHaveProperty('checked', true)
  })

  it('comes open for a refusal about a field in it, and only then', () => {
    render(<NewSession options={OPTIONS} refusal="quantos" />)
    expect(open()).toBeTruthy()
    cleanup()
    // The years are the Limites step's (#1480): the form comes on it.
    render(<NewSession options={OPTIONS} refusal="anos" />)
    expect(open()).toBeNull()
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: REQUEST_STEPS.steps.limites.title,
      }),
    ).toBeTruthy()
    cleanup()
    // The duration is on the page (#272): its refusal leaves it shut.
    render(<NewSession options={OPTIONS} refusal="duracao" />)
    expect(open()).toBeNull()
    cleanup()
    render(<NewSession options={OPTIONS} refusal="presentes" />)
    expect(open()).toBeNull()
  })

  it('counts the films the filters leave on the foot’s button, which closes it (#1424)', async () => {
    const { user } = show()
    await openAdjust(user)
    await user.click(sheet().getByRole('button', { name: /^Drama/ }))
    const use = await sheet().findByRole('button', {
      name: 'Usar filtros · 12 filmes',
    })
    await user.click(use)
    expect(open()).toBeNull()
    expect(adjustCount()).toBe(1)
    expect(night()).toContain('Drama')
  })

  it('counts séries for a Sessão of séries, and says no number when the count fails', async () => {
    const count = vi.mocked(readSessionFilterCount)
    count.mockClear()
    render(<NewSession options={OPTIONS} kind="show" />)
    const user = userEvent.setup({ delay: null })
    await openAdjust(user)
    await user.click(sheet().getByRole('button', { name: /^Drama/ }))
    expect(
      await sheet().findByRole('button', { name: 'Usar filtros · 12 séries' }),
    ).toBeTruthy()
    expect(count.mock.calls.at(-1)).toMatchObject([{ data: { tipo: 'serie' } }])
    // The count that fails leaves the foot waiting, with no number.
    count.mockRejectedValueOnce(new Error('offline'))
    await user.click(sheet().getByRole('button', { name: /^Comédia/ }))
    await waitFor(() => expect(count).toHaveBeenCalledTimes(2))
    expect(sheet().getByText(ADJUST.counting)).toBeTruthy()
    expect(
      sheet().queryByRole('button', { name: 'Usar filtros · 12 séries' }),
    ).toBeNull()
  })

  it('has its sections in the order of use', async () => {
    const { user } = show()
    await openAdjust(user)
    expect(
      sheet()
        .getAllByRole('heading')
        .map((h) => h.textContent)
        .filter((title) =>
          [
            DJ_PANEL.title,
            ADJUST.filters,
            copy.searchFold,
            ADJUST.people,
            copy.constraints,
          ].includes(title ?? ''),
        ),
      // "Parecido com" and the people are the last step's (#1480).
    ).toEqual([DJ_PANEL.title, ADJUST.filters, copy.constraints])
  })
})
