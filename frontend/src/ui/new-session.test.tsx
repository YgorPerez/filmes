// @vitest-environment happy-dom
// The "Nova Sessão" form as the Dono fills it: what it posts is what the
// server reads (`parseSessionRequest`, the same reader the route uses).
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { readSessionFilterCount } from '#/content/sessions'
import {
  parseSessionRequest,
  SESSION_REQUEST_REFUSALS,
} from '#/content/session-request'
import { ADJUST } from './adjust.copy'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { DJ_PANEL } from './dj-panel.copy'
import { POPULARITY } from './dj-panel.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { NewSession } from './new-session'
import { LIST_FILTERS } from './list-filters.copy'
import { OFFERED } from './only-ours.fixture'

// The screen's own props: the test leaves the server module alone.
type Props = ComponentProps<typeof NewSession>
type RequestOptions = NonNullable<Props['options']>
type NewSessionDraft = NonNullable<Props['draft']>
import { SESSIONS } from './sessions.copy'
import { GALLERY_OPTIONS } from './gallery.fixture'

vi.mock('#/content/sessions', () => ({
  readSessionFilterCount: vi.fn<() => Promise<number>>(async () => 12),
}))

afterEach(cleanup)

const OPTIONS: RequestOptions = {
  people: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
    { person: 'quim', name: 'Quim', owner: false },
  ],
  moods: ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido'],
  noMoods: ['leve', 'pra rir', 'tenso'],
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
  presets: [
    {
      name: 'Noite com as crianças',
      fields: {
        moods: ['leve', 'pra rir'],
        noMoods: ['tenso'],
        child: 0,
        maxDuration: 110,
        noSad: true,
      },
      own: false,
    },
    { name: 'Encontro', fields: { moods: ['tenso'], since: 1990 }, own: false },
    { name: 'Sexta leve', fields: { language: 'pt' }, own: true },
  ],
  today: null,
  lists: { ...GALLERY_OPTIONS, moods: ['leve', 'pra rir', 'tenso'] },
}

function show() {
  render(<NewSession options={OPTIONS} />)
  const form = screen.getByRole('form', { name: SESSIONS.form.label })
  return { user: userEvent.setup(), form: form as HTMLFormElement }
}

const posted = (form: HTMLFormElement) => {
  expect(form.method).toBe('post')
  expect(new URL(form.action).pathname).toBe('/sessoes/nova/enviar')
  return parseSessionRequest(new FormData(form))
}

const { form: copy } = SESSIONS

/** The page's status line; the filter sheet's toast region is one too,
 * empty until a filter is taken out. */
const notice = () => {
  const said = screen
    .getAllByRole('status')
    .find((el) => (el.textContent ?? '') !== '')
  if (said === undefined) throw new Error('no status')
  return said
}

const sheet = () =>
  within(screen.getByRole('dialog', { name: ADJUST.title, hidden: true }))

/** Opens "Ajustar" (#1157), the sheet with everything but the Climas and
 * the time. */
/** How many things "Ajustar" holds off their default: the count on its
 * button (#1166). */
const adjustCount = () =>
  Number(
    /\d+/u.exec(
      screen.getByRole('button', { name: ADJUST.title }).textContent ?? '',
    )?.[0] ?? 0,
  )

/** The night on the bar by Recomendar, the request's one summary (#1166). */
const night = () =>
  (
    document.querySelector('[data-action-bar] p:last-of-type')?.textContent ??
    ''
  ).split(' · ')

const openAdjust = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: ADJUST.title }))

/** Sets values on the sheet's filters (#989): a tap includes, two
 * exclude; then Pronto closes it. */
async function onSheet(
  user: ReturnType<typeof userEvent.setup>,
  taps: ReadonlyArray<readonly [string, 1 | 2]>,
) {
  await openAdjust(user)
  for (const [name, times] of taps)
    for (let i = 0; i < times; i++)
      await user.click(
        sheet().getByRole('button', { name: new RegExp(`^${name}`) }),
      )
  await user.click(sheet().getByRole('button', { name: ADJUST.done }))
}

/** Calls whoever is not a chip of "Quem vai assistir?" (#1156): her name
 * in the combobox, or "Criar pessoa nova". */
const call = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(
    screen.getByRole('combobox', { name: new RegExp(copy.others.label) }),
  )
  await user.click(
    within(screen.getByRole('listbox', { name: copy.others.list })).getByRole(
      'option',
      { name },
    ),
  )
}

describe('the Nova Sessão form', () => {
  it('asks for the Dono alone with the padrão Regra by default', () => {
    const { form } = show()
    expect(posted(form)).toEqual({
      ok: { attendees: ['bruno'], rule: 'default', moods: [] },
    })
  })
})

describe('the Nova Sessão form, what it posts', () => {
  it('asks for Séries de TV with the Série toggle (#512)', async () => {
    const { user, form } = show()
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

  it('comes back from "Ler" with the Série toggle on', () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], kind: 'show' },
          reading: null,
        }}
      />,
    )

    expect(
      screen.getByRole<HTMLInputElement>('radio', { name: copy.kinds.serie })
        .checked,
    ).toBe(true)
  })

  it('starts on Série from a show page’s "Nova Sessão parecida com esta" (#930)', () => {
    render(<NewSession options={OPTIONS} similar="tt9050703" kind="show" />)

    expect(
      screen.getByRole<HTMLInputElement>('radio', { name: copy.kinds.serie })
        .checked,
    ).toBe(true)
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
      within(
        screen.getByRole('region', {
          name: copy.choices,
          hidden: true,
        }),
      ).getByRole('checkbox', { name: 'pra rir', hidden: true }),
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
    await user.selectOptions(screen.getByLabelText(copy.child), '7')
    await user.type(
      screen.getByLabelText(copy.triggers, { exact: false }),
      'animal morre',
    )
    // On by default (#996): a tap turns it off.
    await user.click(screen.getByRole('checkbox', { name: copy.unseen }))
    await user.click(screen.getByRole('checkbox', { name: copy.noSlow }))
    await user.click(screen.getByRole('checkbox', { name: copy.noViolence }))
    await user.click(screen.getByRole('checkbox', { name: copy.noSad }))
    await user.click(screen.getByRole('checkbox', { name: copy.watchlistOnly }))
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
        child: 7,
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
    await openAdjust(user)
    const select = screen.getByLabelText(copy.minRating)
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([copy.minRatingNone, '7,5+', '8+', '8,5+', '9+', '9,5+'])

    await user.selectOptions(select, '8.5')

    // On the bar only: "Ajustar" counts it (#1166).
    expect(screen.getAllByText(/nota 8,5\+/)).toHaveLength(1)
    expect(adjustCount()).toBe(1)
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
      ['Anos 90', 1],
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
    expect(adjustCount()).toBe(5)
    expect(night()).toContain(copy.night.filters(3))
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
      copy.unseen,
      copy.noSlow,
      copy.noViolence,
      copy.noSad,
      copy.watchlistOnly,
    ].map(
      (name) =>
        screen.getByRole('checkbox', { name }).closest('label')?.className,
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

  it('offers a child with no age (only “livre”)', async () => {
    const { user, form } = show()
    await openAdjust(user)
    await user.selectOptions(screen.getByLabelText(copy.child), '0')
    expect(posted(form)).toMatchObject({ ok: { child: 0 } })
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

  it.each(SESSION_REQUEST_REFUSALS)('says why it refused %s', (refusal) => {
    render(<NewSession options={OPTIONS} refusal={refusal} />)
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.refusals[refusal],
    )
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
  const climas = screen.getByRole('region', { name: copy.choices })
  expect(adjustCount()).toBe(0)
  fireEvent.change(slider(), { target: { value: '4' } })
  await user.click(within(climas).getByRole('checkbox', { name: 'leve' }))
  // A Clima is of the page, not of the sheet: it does not count.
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
  const climas = screen.getByRole('region', { name: copy.choices })
  await user.click(within(climas).getByRole('checkbox', { name: 'leve' }))
  await user.click(within(climas).getByRole('checkbox', { name: 'pra rir' }))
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

describe('the Nova Sessão form, its start', () => {
  it('starts with the Presentes of “Pedir filme de novo com essa turma”', () => {
    render(<NewSession options={OPTIONS} attendees={['iara', 'quim']} />)
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    expect(posted(form as HTMLFormElement)).toEqual({
      ok: { attendees: ['iara', 'quim'], rule: 'default', moods: [] },
    })
  })

  it('says when the engine cannot run here', () => {
    render(<NewSession options={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.unavailable,
    )
    expect(screen.queryByRole('form')).toBeNull()
  })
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
    const user = userEvent.setup()

    // The search the page came back with opens the sheet on it (#1157).
    await user.click(sheet().getByRole('option', { name: /^Maré Baixa/ }))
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

  it('starts “parecido com” with no search', () => {
    render(<NewSession options={OPTIONS} search={null} />)
    expect(screen.getByText(copy.similarNone)).toBeTruthy()
    expect(
      new FormData(
        screen.getByRole('form', {
          name: SESSIONS.form.label,
        }) as HTMLFormElement,
      ).get('parecido'),
    ).toBe('')
    expect(screen.queryByRole('dialog', { name: ADJUST.title })).toBeNull()
  })
})

const NOTE = '6f1c2a90-0000-4000-8000-000000000001'

const DRAFT: NewSessionDraft = {
  fields: {
    request:
      'a Iara, pelo gosto dela, leve, 3 filmes, até 2h, dos anos 90, nacional',
    attendees: ['iara'],
    rule: 'by',
    by: 'iara',
    moods: ['leve'],
    count: 3,
    maxDuration: 120,
    since: 1990,
    until: 1999,
    language: 'pt',
    child: 7,
    triggers: ['aranha'],
    similar: ['tt9001904'],
    noSlow: true,
    noViolence: true,
    noSad: true,
  },
  reading: {
    understood: ['Presente: Iara', 'Clima: leve'],
    notUnderstood: ['pipoca', 'traz o vinho'],
    ambiguities: [
      {
        field: 'attendees',
        words: 'Teo',
        candidates: [
          { id: 'rosa', label: 'Rosa' },
          { id: 'teo', label: 'Teo' },
        ],
      },
      { field: 'similar', words: 'Amélie', candidates: [] },
    ],
  },
}

const showDraft = (draft: NewSessionDraft, similar?: string) => {
  render(
    <NewSession
      options={OPTIONS}
      draft={draft}
      note={NOTE}
      similar={similar}
    />,
  )
  return screen.getByRole('form', {
    name: SESSIONS.form.label,
  }) as HTMLFormElement
}

describe('the Programas (#402)', () => {
  it('posts the form with the Programa from its chip, and says what it marks', () => {
    const { form } = show()
    const region = within(screen.getByRole('region', { name: copy.choices }))
    const chip = region.getByRole('button', {
      name: 'Noite com as crianças',
    }) as HTMLButtonElement
    expect([chip.form, chip.name, chip.value]).toEqual([
      form,
      'programa',
      'Noite com as crianças',
    ])
    // A chip is the name alone; marked, what it holds is under the chips.
    expect(chip.textContent).toBe('Noite com as crianças')
  })

  it('tags her own Programas after the fixed ones (#635)', () => {
    show()
    const region = within(screen.getByRole('region', { name: copy.choices }))
    const chips = region.getAllByRole('button').map((b) => b.textContent)
    expect(chips.slice(0, 3)).toEqual([
      'Noite com as crianças',
      'Encontro',
      'Sexta leveseu',
    ])
    // The Climas after them, and "Salvar como Programa" last (#1157).
    const group = region
      .getByRole('checkbox', { name: 'leve' })
      .closest('label')?.parentElement
    expect(group?.lastElementChild?.querySelector('summary')?.textContent).toBe(
      'Salvar como Programa',
    )
  })

  it('folds “Salvar como Programa” under the form, its button posting it', () => {
    const { form } = show()
    const button = screen.getByRole('button', {
      name: 'Salvar Programa',
      hidden: true,
    }) as HTMLButtonElement
    expect([button.form, button.name, button.value]).toEqual([
      form,
      'salvar-programa',
      'sim',
    ])
    expect(
      (
        screen.getByRole('textbox', {
          name: /Nome do Programa/,
          hidden: true,
        }) as HTMLInputElement
      ).name,
    ).toBe('programa-nome')
  })

  it('opens the fold with the refusal under the name, and says when it saved', () => {
    render(<NewSession options={OPTIONS} refusal="programa-usado" />)
    const name = screen.getByRole('textbox', { name: /Nome do Programa/ })
    expect(name.getAttribute('aria-invalid')).toBe('true')
    cleanup()
    render(<NewSession options={OPTIONS} programSaved />)
    expect(screen.getByText(/Programa salvo/)).toBeTruthy()
  })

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

  const chip = (name: string) =>
    within(screen.getByRole('region', { name: copy.choices })).getByRole(
      'button',
      { name },
    )

  it('says under each Programa what it marks, before the tap, as the chip’s description (#1166)', () => {
    render(<NewSession options={OPTIONS} />)
    const said = document.getElementById(
      chip('Encontro').getAttribute('aria-describedby') ?? '',
    )
    expect(said?.textContent).toBe('tenso · desde 1990')
    // The chip is the Climas' pill, not a row of its own shape.
    expect(chip('Encontro').className).toContain('rounded-pill')
  })

  it('keeps the Programa’s chip marked while its fields are as it set them (#1103)', async () => {
    const user = userEvent.setup()
    showDraft(CHILD_NIGHT)
    expect(chip('Noite com as crianças').getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(chip('Encontro').getAttribute('aria-pressed')).toBe('false')
    // The child's age refines the Programa: it stays marked.
    await user.click(screen.getByRole('radio', { name: '10' }))
    expect(chip('Noite com as crianças').getAttribute('aria-pressed')).toBe(
      'true',
    )
    // Taking one of its Restrições off unmarks it.
    await openAdjust(user)
    await user.click(screen.getByRole('checkbox', { name: copy.noSad }))
    expect(chip('Noite com as crianças').getAttribute('aria-pressed')).toBe(
      'false',
    )
  })

  it('asks the child’s age right under a child Programa, as chips (#1103)', async () => {
    const user = userEvent.setup()
    const form = showDraft(CHILD_NIGHT)
    const region = within(screen.getByRole('region', { name: copy.choices }))
    const ages = within(
      region.getByRole('radiogroup', { name: copy.youngestAge }),
    )
    expect(
      ages.getAllByRole('radio').map((r) => r.closest('label')?.textContent),
    ).toEqual(['L', '10', '12'])
    expect(
      (ages.getByRole('radio', { name: 'L' }) as HTMLInputElement).checked,
    ).toBe(true)
    // Not again under Mais opções.
    expect(
      screen.queryByRole('combobox', { name: copy.child, hidden: true }),
    ).toBeNull()
    await user.click(ages.getByRole('radio', { name: '12' }))
    expect(posted(form)).toMatchObject({ ok: { child: 12 } })
  })

  it('keeps an age the chips do not offer among them', () => {
    showDraft({ ...CHILD_NIGHT, fields: { ...CHILD_NIGHT.fields, child: 7 } })
    const ages = within(
      screen.getByRole('radiogroup', { name: copy.youngestAge }),
    )
    expect(
      (ages.getByRole('radio', { name: '7' }) as HTMLInputElement).checked,
    ).toBe(true)
  })

  it('says one end of the years on the bar', () => {
    showDraft({
      ...CHILD_NIGHT,
      fields: { ...CHILD_NIGHT.fields, since: 1990 },
    })
    // On the bar only (#1166).
    expect(screen.getAllByText(/de 1990 em diante/u)).toHaveLength(1)
    cleanup()
    showDraft({
      ...CHILD_NIGHT,
      fields: { ...CHILD_NIGHT.fields, until: 1979, minVotes: 50_000 },
    })
    expect(screen.getByText(/até 1979 · 50\.000\+ votos no IMDb/u)).toBeTruthy()
  })

  it('keeps the child’s age under Mais opções with no child Programa', () => {
    show()
    expect(
      screen.queryByRole('radiogroup', { name: copy.youngestAge }),
    ).toBeNull()
    expect(
      screen.getByRole('combobox', { name: copy.child, hidden: true }),
    ).toBeTruthy()
  })

  it('leaves Mais opções with no age when the night had the child limit off (#1116)', () => {
    showDraft({
      fields: { attendees: ['bruno'], rule: 'default', child: false },
      reading: null,
    })
    expect(
      screen.getByRole('combobox', { name: copy.child, hidden: true }),
    ).toHaveProperty('value', '')
  })

  it('shows no Programas when there are none', () => {
    render(<NewSession options={{ ...OPTIONS, presets: [] }} />)
    expect(
      screen.getByRole('region', { name: copy.choicesNoPrograms }),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Encontro' })).toBeNull()
  })
})

describe('reading a sentence (“Ler”)', () => {
  it('posts the form with “ler” from its button, and Enter still sends it', () => {
    const { form } = show()
    const read = screen.getByRole('button', {
      name: copy.read,
    }) as HTMLButtonElement
    expect([read.form, read.name, read.value]).toEqual([form, 'ler', 'sim'])
    // Enter presses the first submit button: not “ler”, but the one that
    // says Enter, so a search not run yet in its field searches instead.
    const first = form.querySelector<HTMLButtonElement>('button[type=submit]')
    expect([first?.name, first?.value]).toEqual(['tecla', 'enter'])
  })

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

  it('says what it understood, what it did not and what it could not decide', () => {
    showDraft(DRAFT)
    const said = notice().textContent
    const { reading } = DRAFT
    // As a sentence: "Presente: Iara" is Iara, "Clima: leve" is leve (#272).
    expect(said).toContain('Entendi: Iara, leve.')
    expect(said).toContain(copy.reading.notUnderstood(reading!.notUnderstood))
    expect(said).toContain(
      copy.reading.ambiguous([{ words: 'Teo', candidates: ['Rosa', 'Teo'] }]),
    )
    // A title the Catálogo lacks opens its search with the words (#272).
    expect(
      screen
        .getByRole('link', { name: copy.reading.missingSearch })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?buscar=Am%C3%A9lie')
  })
})

describe('the form “Ler” filled, unclear titles and nothing understood', () => {
  it('lists the films of an unclear title, each with “Usar”', async () => {
    const form = showDraft({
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
    })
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
    showDraft({
      fields: {},
      reading: { understood: [], notUnderstood: ['pipoca'], ambiguities: [] },
    })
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
    expect(adjustCount()).toBe(10)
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
    render(<NewSession options={OPTIONS} refusal="anos" />)
    expect(open()).toBeTruthy()
    cleanup()
    // The duration is on the page (#272): its refusal leaves it shut.
    render(<NewSession options={OPTIONS} refusal="duracao" />)
    expect(open()).toBeNull()
    cleanup()
    render(<NewSession options={OPTIONS} refusal="presentes" />)
    expect(open()).toBeNull()
  })

  it('counts the films the filters leave over Pronto, which closes it', async () => {
    const { user } = show()
    await openAdjust(user)
    await user.click(sheet().getByRole('button', { name: /^Drama/ }))
    expect(
      await sheet().findByText(
        ADJUST.count(12, { one: 'filme', many: 'filmes' }, false),
      ),
    ).toBeTruthy()
    await user.click(sheet().getByRole('button', { name: ADJUST.done }))
    expect(open()).toBeNull()
    expect(adjustCount()).toBe(1)
    expect(night()).toContain(copy.night.filters(1))
  })

  it('counts séries for a Sessão of séries, and says no number when the count fails', async () => {
    const count = vi.mocked(readSessionFilterCount)
    count.mockClear()
    render(<NewSession options={OPTIONS} kind="show" />)
    const user = userEvent.setup()
    await openAdjust(user)
    await user.click(sheet().getByRole('button', { name: /^Drama/ }))
    expect(
      await sheet().findByText(
        ADJUST.count(12, { one: 'série', many: 'séries' }, false),
      ),
    ).toBeTruthy()
    expect(count.mock.calls.at(-1)).toMatchObject([{ data: { tipo: 'serie' } }])
    // The count that fails leaves the foot waiting, with no number.
    count.mockRejectedValueOnce(new Error('offline'))
    await user.click(sheet().getByRole('button', { name: /^Comédia/ }))
    await waitFor(() => expect(count).toHaveBeenCalledTimes(2))
    expect(sheet().getByText(ADJUST.counting)).toBeTruthy()
    expect(
      sheet().queryByText(
        ADJUST.count(12, { one: 'série', many: 'séries' }, false),
      ),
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
    ).toEqual([
      DJ_PANEL.title,
      ADJUST.filters,
      copy.searchFold,
      ADJUST.people,
      copy.constraints,
    ])
  })
})

describe('the bar by Recomendar (#272)', () => {
  it('says every Restrição as the Cartaz’s label does (#1103)', async () => {
    showDraft(DRAFT)
    const bar = screen
      .getAllByText(/nada lento/u)
      .find((el) => el.closest('[data-action-bar]')) as HTMLElement
    expect(bar.textContent).toBe(
      'Iara · leve · até 2h · parecidos com tt9001904 · nada lento · nada violento · nada triste · com criança de 7 anos · entre 1990 e 1999 · idioma original: pt · sem “aranha” · lista de 3 · pelo gosto de uma Pessoa',
    )
    const user = userEvent.setup()
    await onSheet(user, [
      ['pra rir', 2],
      ['tenso', 2],
    ])
    expect(bar.textContent).toContain(
      'parecidos com tt9001904 · nada pra rir nem tenso · nada lento',
    )
    // "Só filmes que ninguém viu" is the default: the bar says it off (#996).
    await openAdjust(user)
    await user.click(screen.getByRole('checkbox', { name: copy.unseen }))
    expect(bar.textContent).toContain('nada triste · já vistos também')
  })

  it('says só de a Clima (#444)', async () => {
    const { user } = show()
    await onSheet(user, [['tenso', 1]])
    expect(screen.getByText(/só tenso/u).textContent).toContain('só tenso')
  })

  it('says só das listas (#504)', async () => {
    const { user } = show()
    await openAdjust(user)
    await user.click(screen.getByRole('checkbox', { name: copy.watchlistOnly }))
    expect(screen.getAllByText(/só das listas/u)).toHaveLength(1)
  })
})

describe('the bar by Recomendar (#272), the Restrições', () => {
  it('says the minimum duration, alone and with the maximum (#540)', async () => {
    const { user, form } = show()
    await user.type(
      screen.getByLabelText(copy.minDuration, { exact: false }),
      '90',
    )
    expect(screen.getByText(`${copy.alone} · pelo menos 1h30`)).toBeTruthy()
    await user.type(
      screen.getByLabelText(copy.duration, { exact: false }),
      '120',
    )
    expect(screen.getByText(`${copy.alone} · de 1h30 a 2h`)).toBeTruthy()
    expect(posted(form)).toMatchObject({
      ok: { minDuration: 90, maxDuration: 120 },
    })
  })

  it('fills the maximum from a chip, with no typing (#1043)', async () => {
    const { user, form } = show()
    const chips = screen.getByRole('group', { name: copy.time })
    await user.click(within(chips).getByRole('button', { name: '2h' }))
    expect(
      (
        screen.getByLabelText(copy.duration, {
          exact: false,
        }) as HTMLInputElement
      ).value,
    ).toBe('120')
    expect(
      within(chips)
        .getByRole('button', { name: '2h' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(screen.getByText(`${copy.alone} · até 2h`)).toBeTruthy()
    expect(posted(form)).toMatchObject({ ok: { maxDuration: 120 } })
    await user.click(
      within(chips).getByRole('button', { name: copy.durationAny }),
    )
    expect(screen.getByText(copy.alone, { exact: true })).toBeTruthy()
    // The minimum is in Ajustar.
    expect(
      screen
        .getByLabelText(copy.minDuration, { exact: false })
        .closest('dialog'),
    ).toBeTruthy()
  })

  it('opens the minutes field in place from "outra" (#1157)', async () => {
    const { user, form } = show()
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
        .getByRole('button', { name: copy.durationOtherChip })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(
      screen.getByLabelText(copy.durationOther, { exact: false }),
    ).toHaveProperty('value', '110')
  })

  it('says a child with no age, and an included genre as one filter (#1040)', async () => {
    const { user } = show()
    await openAdjust(user)
    await user.selectOptions(
      screen.getByRole('combobox', { name: copy.child }),
      copy.childNoAge,
    )
    await onSheet(user, [['Drama', 1]])
    expect(
      screen.getByText(`${copy.alone} · com criança · + 1 filtro`),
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
  screen.getByRole('checkbox', { name: 'Só o que temos', hidden: true })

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
    const user = userEvent.setup()
    await openAdjust(user)
    expect(screen.getByText('Netflix e Max, da Casa do Bruno')).toBeTruthy()
    await user.click(chip())
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { household: 'casa-do-bruno', onlyOurs: {} },
    })
    expect(screen.getAllByText(/só no que vocês têm/)).toHaveLength(1)
  })

  it('with no Casa, posts the services marked for this Session', async () => {
    render(<NewSession options={{ ...OPTIONS, services: OFFERED }} />)
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    const user = userEvent.setup()
    await openAdjust(user)
    await user.click(chip())
    await user.click(screen.getByRole('checkbox', { name: 'Globoplay' }))
    await user.click(screen.getByRole('checkbox', { name: 'MUBI' }))
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { onlyOurs: { services: [307, 11] } },
    })
  })
})

describe('Só o que temos (#500), from a draft', () => {
  it('with no Casa and no service marked, refuses it', async () => {
    const { user, form } = show()
    await openAdjust(user)
    await user.click(chip())
    expect(posted(form)).toEqual({ refused: 'servicos' })
  })

  it('comes on, counted on Ajustar and said on the bar, for a draft that asked it', () => {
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
    expect(adjustCount()).toBe(1)
    expect(night()).toContain('só no que vocês têm')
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
    const user = userEvent.setup()
    await call(user, 'Iara')
    expect(screen.queryByText(copy.today(['Iara'], '20h05'))).toBeNull()
    expect(screen.queryByRole('button', { name: copy.another })).toBeNull()
    await user.click(screen.getByRole('button', { name: copy.submit }))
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
    expect(screen.queryByRole('button', { name: copy.submit })).toBeNull()
  })

  it('adds a Pessoa with Enter in “Mais alguém?”, asking nothing about it (#971)', async () => {
    const sent = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
    vi.stubGlobal('fetch', sent)
    try {
      render(<NewSession options={{ ...OPTIONS, today: TODAY }} />)
      const user = userEvent.setup()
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
      const user = userEvent.setup()
      await call(user, 'Quim')
      await user.click(screen.getByRole('button', { name: copy.submit }))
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
    expect(screen.getByRole('button', { name: copy.submit })).toBeTruthy()
  })
})
