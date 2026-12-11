// @vitest-environment happy-dom
// The "Nova Sessão" form as the Dono fills it: what it posts is what the
// server reads (`parseSessionRequest`, the same reader the route uses).
// Here stay the cases no story plays: the form filled through "Ajustar"
// (its count is a mocked server function, and its filters come from options
// no story has), the Painel's slider, and the drafts a story does not set
// up. What the form shows and posts as it opens is in `new-session.stories`.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { readSessionFilterCount } from '#/content/sessions'
import { ADJUST } from './adjust.copy'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { DJ_PANEL } from './dj-panel.copy'
import { NewSession } from './new-session'
import { LIST_FILTERS } from './list-filters.copy'
import { REQUEST_STEPS } from './request-steps.copy'

import {
  adjustCount,
  call,
  copy,
  goTo,
  DRAFT,
  NOTE,
  night,
  notice,
  onSheet,
  openAdjust,
  OPTIONS,
  posted,
  sheet,
  show,
  showDraft,
  type NewSessionDraft,
} from './new-session.fixture'
import { SESSIONS } from './sessions.copy'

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

describe('the Nova Sessão form, the filter sheet (#989)', () => {
  it('posts the people the name page sent, as Com (#650)', () => {
    render(<NewSession options={OPTIONS} withPeople="Q9000006" />)
    const form = screen.getByRole('form', { name: SESSIONS.form.label })

    expect(posted(form as HTMLFormElement)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: [],
        withPeople: ['Q9000006'],
      },
    })
  })

  it('keeps the people a draft asked', () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], withPeople: ['Q9000001'] },
          reading: null,
        }}
      />,
    )
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { withPeople: ['Q9000001'] },
    })
  })

  it('posts Só de and Nada de a Clima and the list filters, each included or excluded', async () => {
    const { user, form } = show()
    await onSheet(user, [
      ['Drama', 1],
      ['Terror', 2],
      ['tenso', 1],
      ['pra rir', 2],
      ['Anos 1990', 1],
    ])

    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: ['tenso'],
        onlyMoods: ['tenso'],
        noMoods: ['pra rir'],
        filters: {
          include: { genres: ['Drama'], decades: [1990] },
          exclude: { genres: ['Horror'] },
        },
      },
    })
    // The decade included is the Limites step's (#1506): Ajustar counts
    // the four others.
    expect(adjustCount()).toBe(4)
    // The bar names each filter as the sheet does (#1239).
    await user.keyboard('{Escape}')
    expect(night()).toEqual(
      expect.arrayContaining(['Drama', 'sem Terror', 'Anos 1990']),
    )
  })

  it('keeps only a tag’s films, or turns one away', async () => {
    const { user, form } = show()
    await onSheet(user, [
      ['assalto', 1],
      ['loop no tempo', 2],
    ])

    expect(posted(form)).toMatchObject({
      ok: {
        tags: ['heist'],
        onlyTags: ['heist'],
        filters: { exclude: { tags: ['time loop'] } },
      },
    })
  })

  it('starts with what a draft asked, Nada de a Clima excluded', async () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], moods: [], noMoods: ['tenso'] },
          reading: { understood: [], notUnderstood: [], ambiguities: [] },
        }}
      />,
    )
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    // What is off the default is counted on "Ajustar", and said on the
    // bar (#1166).
    expect(adjustCount()).toBe(1)
    expect(night()).toContain(copy.night.noMoods(['tenso']))
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { noMoods: ['tenso'] },
    })
  })
})

describe('the Nova Sessão form, Mais opções (#346)', () => {
  it('gives the on/off Restrições one pill shape', async () => {
    const { user } = show()
    await openAdjust(user)
    const shapes = [
      copy.noSlow,
      copy.noViolence,
      copy.noSad,
      copy.watchlistOnly,
    ].map(
      (name) =>
        screen.getByRole('checkbox', { name, hidden: true }).closest('label')
          ?.className,
    )
    expect(new Set(shapes).size).toBe(1)
  })
})

describe('the Nova Sessão form, the Série and refusals', () => {
  it('starts the Série na ordem at its default, marked, and offers the other two', async () => {
    const { user, form } = show()
    await openAdjust(user)
    const group = screen.getByRole('region', { name: copy.seriesOrder })
    const radios = within(group).getAllByRole('radio')

    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual([
      `${copy.seriesOrders.anterior} · ${copy.seriesOrderDefault}`,
      copy.seriesOrders.todos,
      copy.seriesOrders['tanto-faz'],
    ])
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([
      true,
      false,
      false,
    ])
    await user.click(
      screen.getByRole('radio', { name: copy.seriesOrders['tanto-faz'] }),
    )
    expect(posted(form)).toMatchObject({ ok: { seriesOrder: 'off' } })
  })

  it('takes an age the sentence read on its chips, or off (#1276)', async () => {
    const form = showDraft({
      fields: { attendees: ['bruno'], rule: 'default', child: 7 },
      reading: null,
    })
    const user = userEvent.setup({ delay: null })
    const ages = within(
      screen.getByRole('radiogroup', { name: copy.youngestAge, hidden: true }),
    )
    await user.click(ages.getByRole('radio', { name: 'L', hidden: true }))
    expect(posted(form)).toMatchObject({ ok: { child: 0 } })
    await user.click(
      ages.getByRole('radio', { name: copy.childNone, hidden: true }),
    )
    expect(posted(form)).toMatchObject({ ok: { child: false } })
  })

  it('refuses “o gosto de uma Pessoa” for someone who is not a Presente', async () => {
    const { user, form } = show()
    await openAdjust(user)
    await user.click(screen.getByRole('radio', { name: copy.rules.de }))
    await user.selectOptions(
      screen.getByRole('combobox', { name: /^De quem/ }),
      'quim',
    )
    expect(posted(form)).toEqual({ refused: 'de' })
  })

  it('refuses no Presente', async () => {
    const { user, form } = show()
    await user.click(screen.getByRole('checkbox', { name: /Bruno/ }))
    expect(posted(form)).toEqual({ refused: 'presentes' })
  })
})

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

it('puts the Climas on the page, counts on "Ajustar" what is off the default and names it on the bar (#933, #1166)', async () => {
  const { user } = show()
  expect(adjustCount()).toBe(0)
  fireEvent.change(slider(), { target: { value: '4' } })
  await goTo(user, 'clima')
  await user.click(screen.getByRole('checkbox', { name: 'leve' }))
  // A Clima is a step's, not of the sheet: it does not count.
  await goTo(user, 'resumo')
  expect(adjustCount()).toBe(1)
  expect(
    document.getElementById(
      screen
        .getByRole('button', { name: ADJUST.title })
        .getAttribute('aria-describedby') ?? '',
    )?.textContent,
  ).toBe(ADJUST.offDefault(1))
  expect(night()).toEqual([copy.alone, 'leve', 'Desconhecido'])
})

it('names the sheet’s Climas Só de or Nada de, with the page’s picks beside them (#1040)', async () => {
  const { user } = show()
  await goTo(user, 'clima')
  await user.click(screen.getByRole('checkbox', { name: 'leve' }))
  await user.click(screen.getByRole('checkbox', { name: 'pra rir' }))
  await openAdjust(user)
  const group = sheet().getByRole('region', {
    name: LIST_FILTERS.sessionMoods,
  })
  expect(group.textContent).toContain('Na página: leve, pra rir')
  // Nothing on the page is a Só de: the chips are free.
  expect(
    within(group).getByRole('button', { name: /^leve/ }).dataset.state,
  ).toBe('none')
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

/** The Catálogo search for "mare": one film. */
const MARE = {
  query: 'mare',
  found: {
    query: 'mare',
    films: [
      {
        id: 'tt9000102',
        title: 'Maré Baixa',
        year: 2015,
        votes: 32000,
        rating: null,
        directors: ['Helena Prado'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [],
    genres: [],
    shows: [],
    series: [],
  },
}

describe('the Catálogo search', () => {
  it('adds the film the Catálogo search found to “parecido com”, in place', async () => {
    render(<NewSession options={OPTIONS} search={MARE} similar="tt9000101" />)
    const form = screen.getByRole('form', {
      name: SESSIONS.form.label,
    }) as HTMLFormElement
    const user = userEvent.setup({ delay: null })

    // The search the page came back with opens the Parecido step on it
    // (#1480).
    await user.click(screen.getByRole('option', { name: /^Maré Baixa/ }))
    expect(posted(form)).toMatchObject({
      ok: { similar: ['tt9000101', 'tt9000102'] },
    })
    // Taken twice, it is still one film; its × lets it go. The field keeps
    // the text, so the list opens again on it.
    await user.click(
      screen.getByRole('combobox', { name: SESSIONS.form.searchLabel }),
    )
    await user.click(screen.getByRole('option', { name: /^Maré Baixa/ }))
    await user.click(
      screen.getByRole('button', {
        name: CATALOG_SEARCH.remove('Maré Baixa (2015)'),
      }),
    )
    expect(new FormData(form).get('parecido')).toBe('tt9000101')
  })
})

describe('the Programas (#402)', () => {
  /** The form as the child Programa's chip leaves it: what the Dono had,
   * and the Programa's fields on top. */
  const CHILD_NIGHT: NewSessionDraft = {
    fields: {
      attendees: ['bruno', 'iara'],
      rule: 'default',
      moods: ['leve', 'pra rir'],
      noMoods: ['tenso'],
      child: 0,
      maxDuration: 110,
      noSad: true,
    },
    reading: null,
  }

  it('keeps an age the chips do not offer among them, in order', () => {
    showDraft({ ...CHILD_NIGHT, fields: { ...CHILD_NIGHT.fields, child: 7 } })
    const ages = within(
      screen.getByRole('radiogroup', { name: copy.youngestAge, hidden: true }),
    )
    expect(
      (ages.getByRole('radio', { name: '7', hidden: true }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(
      ages
        .getAllByRole('radio', { hidden: true })
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['L', '7', '10', '12'])
  })

  it('is the one child control, on the youngest child’s age (#1276)', () => {
    const options = {
      ...OPTIONS,
      people: [
        ...OPTIONS.people,
        { person: 'teo', name: 'Teo', owner: false, childAge: 9 },
      ],
    }
    const fields = { ...CHILD_NIGHT.fields, attendees: ['bruno', 'teo'] }
    render(
      <NewSession
        options={options}
        draft={{ ...CHILD_NIGHT, fields: { ...fields, child: 9 } }}
      />,
    )
    const ages = within(
      screen.getByRole('radiogroup', { name: copy.youngestAge, hidden: true }),
    )
    expect(
      (ages.getByRole('radio', { name: '9', hidden: true }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(screen.getByText(copy.youngestAgeOf('Teo', 9))).toBeTruthy()
    // Neither the "por causa de" box nor a select in "Ajustar".
    expect(
      screen.queryByRole('checkbox', {
        name: /Criança de 9 anos/,
        hidden: true,
      }),
    ).toBeNull()
    expect(
      screen.queryByRole('combobox', { name: copy.child, hidden: true }),
    ).toBeNull()
  })

  it('says one end of the years on the bar', () => {
    showDraft({
      ...CHILD_NIGHT,
      fields: { ...CHILD_NIGHT.fields, since: 1990 },
    })
    // On the bar and on the summary's Limites line (#1480).
    expect(screen.getAllByText(/de 1990 em diante/u)).toHaveLength(2)
    cleanup()
    showDraft({
      ...CHILD_NIGHT,
      fields: { ...CHILD_NIGHT.fields, until: 1979, minVotes: 50_000 },
    })
    expect(screen.getByText(/até 1979 · 50\.000\+ votos no IMDb/u)).toBeTruthy()
  })

  it('shows no child control when the night had the limit off and no child comes (#1116, #1276)', () => {
    showDraft({
      fields: { attendees: ['bruno'], rule: 'default', child: false },
      reading: null,
    })
    expect(
      screen.queryByRole('radiogroup', { name: copy.youngestAge }),
    ).toBeNull()
    expect(
      screen.queryByRole('combobox', { name: copy.child, hidden: true }),
    ).toBeNull()
  })

  it('shows no Programas when there are none', () => {
    render(<NewSession options={{ ...OPTIONS, presets: [] }} />)
    // The sentence is still a way to the summary (#1480).
    expect(screen.getByLabelText(copy.words, { exact: false })).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Encontro', hidden: true }),
    ).toBeNull()
  })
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
