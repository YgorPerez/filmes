// @vitest-environment happy-dom
// The edit form of an open Session (#372): filled with the current
// version, posting to its route, and the pages with no form.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { ADJUST } from './adjust.copy'
import { POPULARITY } from './dj-panel.fixture'
import { PROGRAMS } from './programs.copy'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { FROM_HOUSEHOLD, TO_PICK } from './only-ours.fixture'
import { REQUEST_CHOICES } from './request-choices.copy'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { parseSessionEdit } from '#/content/session-request'
import { SessionEditScreen } from './session-edit'
import { SESSION_EDIT } from './session-edit.copy'

vi.mock('#/content/sessions', () => ({
  readSessionFilterCount: vi.fn<() => Promise<number>>(async () => 12),
}))

afterEach(cleanup)

const ID = '2026-11-20-iara'
const PAGE = {
  id: ID,
  fields: {
    request: 'algo bom',
    moods: ['leve'],
    maxDuration: 120,
    minDuration: 90,
    noSlow: true,
    minRating: 8,
    similar: ['tt9006701'],
  },
  moods: ['leve', 'tenso', 'desconhecido'],
  noMoods: ['leve', 'tenso'],
  ours: TO_PICK,
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
  kind: 'film' as const,
  lists: { ...GALLERY_OPTIONS, moods: ['leve', 'tenso'] },
  attendees: ['bruno', 'teo'],
  people: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
    { person: 'teo', name: 'Teo', owner: false },
  ],
}

/** A service's box in "Ajustar", shut or open. */
const service = (name: string) =>
  screen.getByRole('checkbox', { name, hidden: true })

/** "Ajustar" open, or null. */
const adjust = () => screen.queryByRole('dialog', { name: ADJUST.title })

/** How many things "Ajustar" holds off their default: the count on its
 * button (#1166). */
const adjustCount = () => {
  // The button names the change (#1353); its description counts them.
  const said = screen
    .getByRole('button', { name: ADJUST.title })
    .getAttribute('aria-describedby')
  const text = said ? document.getElementById(said)?.textContent : ''
  return Number(/\d+/u.exec(text ?? '')?.[0] ?? 0)
}

it('is filled with the current version and posts to the Session’s edit', () => {
  render(<SessionEditScreen id={ID} page={PAGE} />)
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  expect(form.getAttribute('action')).toBe(`/sessoes/${ID}/pedido/enviar`)
  expect(screen.getByLabelText(new RegExp(SESSION_EDIT.words))).toHaveProperty(
    'value',
    'algo bom',
  )
  expect(
    screen.getByLabelText(new RegExp(SESSION_EDIT.form.durationOther)),
  ).toHaveProperty('value', '120')
  expect(
    screen.getByLabelText(new RegExp(SESSION_EDIT.form.minDuration)),
  ).toHaveProperty('value', '90')
  expect(
    screen.getByRole('checkbox', {
      name: SESSION_EDIT.form.noSlow,
      hidden: true,
    }),
  ).toHaveProperty('checked', true)
  expect(screen.getByLabelText(SESSION_EDIT.form.minRating)).toHaveProperty(
    'value',
    '8',
  )
  expect(parseSessionEdit(new FormData(form as HTMLFormElement))).toMatchObject(
    { ok: { similar: ['tt9006701'] } },
  )
  expect(screen.getByRole('link', { name: SESSION_EDIT.back })).toHaveProperty(
    'pathname',
    `/sessoes/${ID}`,
  )
})

it('sends the Casa’s services with Só o que temos, on as the Session asked', () => {
  const { container } = render(
    <SessionEditScreen
      id={ID}
      page={{
        ...PAGE,
        fields: { ...PAGE.fields, onlyOurs: { services: [8] } },
        ours: FROM_HOUSEHOLD,
      }}
    />,
  )
  expect(
    screen.getByRole('checkbox', { name: 'Só o que temos', hidden: true }),
  ).toHaveProperty('checked', true)
  expect(screen.getByText('Netflix e Max, da Casa do Bruno')).toBeTruthy()
  const sent = [
    ...container.querySelectorAll<HTMLInputElement>(
      'input[type="hidden"][name="servico"]',
    ),
  ].map((input) => input.value)
  expect(sent).toEqual(['8', '1899'])
})

it('without a Casa, marks the services the Session asked in the picker', () => {
  render(
    <SessionEditScreen
      id={ID}
      page={{
        ...PAGE,
        fields: { ...PAGE.fields, onlyOurs: { services: [11, 42] } },
      }}
    />,
  )
  expect(service('MUBI')).toHaveProperty('checked', true)
  // One TMDB's list does not name now keeps its place, by its id.
  expect(service('serviço 42')).toHaveProperty('checked', true)
  expect(service('Netflix')).toHaveProperty('checked', false)
})

it('keeps the people of Com and posts them, so leaving them out drops them (#650)', () => {
  render(
    <SessionEditScreen
      id={ID}
      page={{ ...PAGE, fields: { moods: [], withPeople: ['Q9000006'] } }}
    />,
  )
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  expect(adjust()).toBeNull()
  expect(adjustCount()).toBe(1)
  expect(parseSessionEdit(new FormData(form as HTMLFormElement))).toEqual({
    ok: {
      moods: [],
      withPeople: ['Q9000006'],
      attendees: ['bruno', 'teo'],
      // Every slider at its default is a Painel too (#933).
      panel: {},
    },
  })
})

it('checks the Presentes it was given, among every Pessoa (#548)', () => {
  const { container } = render(<SessionEditScreen id={ID} page={PAGE} />)
  const checked = (name: string) =>
    screen.getByRole('checkbox', { name: new RegExp(name) })
  expect(checked('Bruno')).toHaveProperty('checked', true)
  expect(checked('Teo')).toHaveProperty('checked', true)
  // Who is not a Presente waits in the combobox (#1156).
  expect(screen.queryByRole('checkbox', { name: /Iara/ })).toBeNull()
  fireEvent.focus(screen.getByRole('combobox', { name: /Chamar mais alguém/ }))
  expect(screen.getByRole('option', { name: 'Iara' })).toBeTruthy()
  expect(
    container.querySelector('input[name="presentes-campo"]'),
  ).toHaveProperty('value', 'sim')
})

it('says why the form was refused', () => {
  render(<SessionEditScreen id={ID} page={PAGE} refusal="ausente" />)
  expect(screen.getByText(SESSION_EDIT.refusals.ausente)).toBeTruthy()
})

it('has no form for a told Session, a Dono who was not there or none', () => {
  for (const [page, text] of [
    ['closed', SESSION_EDIT.closed],
    ['absent', SESSION_EDIT.absent],
    ['unknown', SESSION_EDIT.unknown],
    [null, SESSION_EDIT.unavailable],
  ] as const) {
    render(<SessionEditScreen id={ID} page={page} />)
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByRole('form')).toBeNull()
    cleanup()
  }
})

it('saves the form as a Programa from a fold above its own button, as Nova Sessão (#635, #971)', () => {
  render(<SessionEditScreen id={ID} page={PAGE} programSaved />)
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  const buttons = [
    ...form.querySelectorAll<HTMLButtonElement>('button[type="submit"]'),
  ]
  // The first, hidden, is the one Enter presses: it saves the edit.
  expect(buttons.map((b) => [b.textContent, b.hidden])).toEqual([
    [SESSION_EDIT.submit, true],
    ['Salvar Programa', false],
    [SESSION_EDIT.submit, false],
  ])
  expect(buttons[0]?.getAttribute('name')).toBeNull()
  expect(screen.getByText(/Programa salvo/)).toBeTruthy()
})

it('has Nova Sessão’s choices: the Climas on the page, the Painel and the tags (#933)', () => {
  render(
    <SessionEditScreen
      id={ID}
      page={{
        ...PAGE,
        fields: {
          ...PAGE.fields,
          panel: { popularity: 4 },
          tags: ['heist'],
        },
      }}
    />,
  )
  const climas = within(
    screen.getByRole('group', { name: SESSION_EDIT.form.moods }),
  )
  expect(adjustCount()).toBeGreaterThanOrEqual(2)
  expect(climas.getByRole('checkbox', { name: 'leve' })).toHaveProperty(
    'checked',
    true,
  )
  // The popularity Clima is the slider's step, not a chip.
  expect(climas.queryByRole('checkbox', { name: 'desconhecido' })).toBeNull()
  expect(
    screen.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
      hidden: true,
    }),
  ).toHaveProperty('value', '4')
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  const parsed = parseSessionEdit(new FormData(form as HTMLFormElement))
  expect(parsed).toMatchObject({
    ok: { panel: { popularity: 4 }, tags: ['heist'] },
  })
})

it('is Nova Sessão’s screen: the card, the time, Ajustar, then the words (#1157)', async () => {
  render(
    <SessionEditScreen
      id={ID}
      page={{ ...PAGE, fields: { moods: [], similar: ['tt9006701'] } }}
    />,
  )
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  // One fold on the page, the Programa's small form; the rest is the sheet.
  expect(
    [...form.querySelectorAll('details > summary')]
      .filter((summary) => summary.closest('dialog') === null)
      .map((summary) => summary.textContent),
  ).toEqual([PROGRAMS.save.summary])
  const at = (el: Element) =>
    [...form.querySelectorAll('*')].indexOf(el as HTMLElement)
  const order = [
    screen.getByRole('group', { name: SESSION_EDIT.form.moods }),
    screen.getByRole('group', { name: SESSION_EDIT.form.time }),
    screen.getByLabelText(new RegExp(SESSION_EDIT.words)),
    screen.getByRole('button', { name: ADJUST.title }),
  ].map(at)
  expect(order).toEqual(order.toSorted((a, b) => a - b))
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: ADJUST.title }))
  expect(
    within(adjust() as HTMLElement).getByRole('combobox', {
      name: SESSION_EDIT.form.searchLabel,
    }),
  ).toBeTruthy()
})

it('opens Ajustar for a refusal about a field in it', () => {
  render(<SessionEditScreen id={ID} page={PAGE} refusal="parecido" />)
  expect(adjust()).toBeTruthy()
  cleanup()
  render(<SessionEditScreen id={ID} page={PAGE} refusal="presentes" />)
  expect(adjust()).toBeNull()
})

it('opens Ajustar when the page comes back refused on one of its fields', () => {
  const { rerender } = render(<SessionEditScreen id={ID} page={PAGE} />)
  expect(adjust()).toBeNull()
  rerender(<SessionEditScreen id={ID} page={PAGE} refusal="anos" />)
  expect(adjust()).toBeTruthy()
})

it('shows the Session’s kind without a choice, as a redo keeps it (#933)', () => {
  render(<SessionEditScreen id={ID} page={{ ...PAGE, kind: 'show' }} />)
  expect(screen.getByText('Série')).toBeTruthy()
  expect(screen.getByText(new RegExp(REQUEST_CHOICES.kindFixed))).toBeTruthy()
  expect(screen.queryByRole('radio', { name: 'Filme' })).toBeNull()
})

it('starts the filter sheet with the Session’s filters and posts them again (#989)', () => {
  render(
    <SessionEditScreen
      id={ID}
      page={{
        ...PAGE,
        fields: {
          moods: [],
          noMoods: ['tenso'],
          filters: {
            include: { genres: ['Drama'] },
            exclude: { decades: [1970] },
          },
        },
      }}
    />,
  )
  const form = screen.getByRole('form', { name: SESSION_EDIT.label })
  expect(adjustCount()).toBe(3)
  expect(parseSessionEdit(new FormData(form as HTMLFormElement))).toMatchObject(
    {
      ok: {
        noMoods: ['tenso'],
        filters: {
          include: { genres: ['Drama'] },
          exclude: { decades: [1970] },
        },
      },
    },
  )
})

it('holds the child’s age in the "por causa de" box, not in Mais opções (#1116)', () => {
  const people = PAGE.people.map((p) =>
    p.person === 'teo' ? { ...p, childAge: 9 } : p,
  )
  const asked = (child: number | false) => {
    cleanup()
    render(
      <SessionEditScreen
        id={ID}
        page={{ ...PAGE, people, fields: { ...PAGE.fields, child } }}
      />,
    )
    const form = screen.getByRole('form', { name: SESSION_EDIT.label })
    return {
      box: screen.getByRole('checkbox', { name: /Criança de 9 anos/ }),
      parsed: parseSessionEdit(new FormData(form as HTMLFormElement)),
    }
  }
  const same = asked(9)
  expect(same.box).toHaveProperty('checked', true)
  expect(same.parsed).toMatchObject({ ok: { child: 9 } })
  const off = asked(false)
  expect(off.box).toHaveProperty('checked', false)
  expect(off.parsed).toMatchObject({ ok: { child: false } })
  // Another age stays the pick in Mais opções, over the box.
  expect(asked(12).parsed).toMatchObject({ ok: { child: 12 } })
  // One "Criança" on the page (#1212): the select is another age, and its
  // empty choice is the box's.
  asked(9)
  const other = screen.getByRole('combobox', {
    name: /Outra idade/,
    hidden: true,
  })
  expect(
    within(other).getByRole('option', {
      name: 'a da caixa de cima',
      hidden: true,
    }),
  ).toBeTruthy()
  expect(
    screen.queryByRole('combobox', { name: /^Criança/, hidden: true }),
  ).toBeNull()
})

it('pins the save bar to the foot, with what the edit changed in a line (#1166)', async () => {
  render(<SessionEditScreen id={ID} page={PAGE} />)
  const user = userEvent.setup()
  const save = screen.getByRole('button', { name: SESSION_EDIT.submit })
  const bar = save.closest('[data-action-bar]') as HTMLElement
  const line = () => within(bar).getByRole('status').textContent
  // The form as it came: nothing to say yet.
  expect(line()).toBe(SESSION_EDIT.changed([], []))
  // A Clima in, another out, and somebody else coming, each by name.
  const climas = within(
    screen.getByRole('group', { name: SESSION_EDIT.form.moods }),
  )
  await user.click(climas.getByRole('checkbox', { name: 'tenso' }))
  expect(line()).toBe('Entra: tenso.')
  await user.click(climas.getByRole('checkbox', { name: 'leve' }))
  await user.click(screen.getByRole('checkbox', { name: 'Teo' }))
  expect(line()).toBe('Entra: tenso. Sai: Teo · leve.')
  // Back to what it was: nothing changed again.
  await user.click(climas.getByRole('checkbox', { name: 'tenso' }))
  await user.click(climas.getByRole('checkbox', { name: 'leve' }))
  await user.click(screen.getByRole('checkbox', { name: 'Teo' }))
  expect(line()).toBe('Nada mudou ainda.')
  // What only the sheet holds counts too: a filter of "Ajustar".
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.click(
    within(adjust() as HTMLElement).getByRole('button', { name: /^Drama/u }),
  )
  expect(line()).toBe('Entra: + 1 filtro.')
  // While it posts, the line says the list is being redone (#1084).
  fireEvent.submit(save.closest('form') as HTMLFormElement, {
    submitter: save,
  })
  expect(line()).toBe('Refazendo a lista…')
  expect(save).toHaveProperty('disabled', true)
})
