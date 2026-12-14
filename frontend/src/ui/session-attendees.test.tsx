// @vitest-environment happy-dom
// Who watches, in Nova Sessão and in Editar Presentes: a Presente checked
// below the ruler's minimum gets a link to the rating mode under the chips
// (#571, #971), and Nova Sessão makes a Pessoa in place (#971).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { AttendeeOptions, SessionAttendees } from './session-link'
import { PEOPLE as PEOPLE_COPY } from './people-labels'
import { SESSIONS } from './session-actions'

afterEach(cleanup)

type People = Parameters<typeof AttendeeOptions>[0]['people']

const PEOPLE: People = [
  { person: 'bruno', name: 'Bruno', owner: true, ratingMode: true },
  { person: 'iara', name: 'Iara', owner: false, ratingMode: true },
  { person: 'quim', name: 'Quim', owner: false },
]

const rateLink = (name: string) =>
  screen.queryByRole('link', { name: SESSIONS.form.ratingModeLabel(name) })

describe('the Presentes and the rating mode (#571)', () => {
  it('links each Presente checked below the minimum to the rating mode, and no one else (#971)', () => {
    render(<AttendeeOptions people={PEOPLE} selected={['bruno', 'iara']} />)
    expect(rateLink('Iara')?.getAttribute('href')).toBe(
      '/galeria/avaliar?pessoa=iara',
    )
    // The Dono who looks rates for herself.
    expect(
      screen
        .getByRole('link', { name: SESSIONS.form.ratingModeOwnLabel })
        .getAttribute('href'),
    ).toBe('/galeria/avaliar')
    expect(rateLink('Quim')).toBeNull()
    // The link sits under the chips, not beside them (#933).
    expect(screen.getByRole('checkbox', { name: 'Iara' })).toBeTruthy()
    expect(
      screen
        .getByRole('checkbox', { name: 'Iara' })
        .closest('label')
        ?.parentElement?.querySelector('a'),
    ).toBeNull()
    // One block: the line, then a list of the links.
    expect(rateLink('Iara')?.closest('ul')?.children).toHaveLength(2)
    // Two of them: one line of names, each the whole sentence to the
    // screen reader (#1158).
    expect(screen.getByText(SESSIONS.form.fewRatingsMany)).toBeTruthy()
    expect(rateLink('Iara')?.textContent).toBe('Iara')
    expect(
      screen.getByRole('link', { name: SESSIONS.form.ratingModeOwnLabel })
        .textContent,
    ).toBe(SESSIONS.form.ratingModeOwnShort)
  })
})

describe('attendee links in new and edited sessions', () => {
  it('follows the chips: unchecked, her link goes; checked, it comes (#971)', () => {
    render(<AttendeeOptions people={PEOPLE} chips={['iara']} />)
    // Only the Dono is checked to start with.
    expect(rateLink('Iara')).toBeNull()
    expect(screen.getByText(SESSIONS.form.fewRatings)).toBeTruthy()
    // Alone, her link is the sentence itself.
    expect(
      screen.getByRole('link', { name: SESSIONS.form.ratingModeOwnLabel })
        .textContent,
    ).toBe(SESSIONS.form.ratingModeOwnLabel)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Iara' }))
    expect(rateLink('Iara')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Bruno/ }))
    expect(
      screen.queryByRole('link', { name: SESSIONS.form.ratingModeOwnLabel }),
    ).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Iara' }))
    expect(screen.queryByText(SESSIONS.form.fewRatings)).toBeNull()
  })

  it('links them in Editar Presentes too', () => {
    render(
      <SessionAttendees
        session={{
          id: '2026-11-21-1',
          date: '2026-11-21',
          request: null,
          attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
          recommendation: [],
          open: true,
          chosen: null,
          moods: [],
          constraints: [],
          version: 1,
          toTell: false,
          additions: [],
        }}
        people={PEOPLE}
      />,
    )
    // Iara is not among this Session's Presentes.
    expect(rateLink('Iara')).toBeNull()
    expect(
      screen.getByRole('link', { name: SESSIONS.form.ratingModeOwnLabel }),
    ).toBeTruthy()
    expect(
      screen.queryByRole('textbox', { name: /Vai ver com alguém/ }),
    ).toBeNull()
  })
})

describe('the redo while it posts (#1084)', () => {
  it('says the list is being redone and turns the button off', () => {
    render(
      <SessionAttendees
        session={{
          id: '2026-11-21-1',
          date: '2026-11-21',
          request: null,
          attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
          recommendation: [],
          open: true,
          chosen: null,
          moods: [],
          constraints: [],
          version: 1,
          toTell: false,
          additions: [],
        }}
        people={PEOPLE}
      />,
    )
    const redo = screen.getByRole<HTMLButtonElement>('button', {
      name: SESSIONS.editAttendees.redo,
    })
    expect(screen.queryByText(SESSIONS.editAttendees.redoing)).toBeNull()
    fireEvent.submit(redo.form!, { submitter: redo })
    expect(screen.getByRole('status').textContent).toBe(
      SESSIONS.editAttendees.redoing,
    )
    expect(redo.disabled).toBe(true)
    // Back to this page from the browser's cache: nothing is running.
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted: true }),
      )
    })
    expect(screen.getByRole('status').textContent).toBe('')
    expect(redo.disabled).toBe(false)
  })
})

/** The combobox of whoever is not a chip. */
const others = () =>
  screen.getByRole('combobox', {
    name: new RegExp(SESSIONS.form.others.label),
  })

const option = (name: string | RegExp) => screen.getByRole('option', { name })

describe('the chips and the combobox (#1156)', () => {
  it('shows the Dono, the Casa and who was marked as chips; the rest waits in the combobox', () => {
    render(
      <AttendeeOptions people={PEOPLE} chips={['iara']} selected={['bruno']} />,
    )
    expect(
      screen
        .getAllByRole('checkbox')
        .map((box) => [
          (box as HTMLInputElement).value,
          (box as HTMLInputElement).checked,
        ]),
    ).toEqual([
      ['bruno', true],
      ['iara', false],
    ])
    fireEvent.focus(others())
    expect(
      screen.getAllByRole('option').map((item) => item.textContent),
    ).toEqual(['Quim'])
  })

  it('searches by name without accents, and a Pessoa picked becomes a marked chip', () => {
    const people: People = [
      ...PEOPLE,
      { person: 'ze', name: 'Zé', owner: false, ratingMode: true },
    ]
    render(<AttendeeOptions people={people} />)
    fireEvent.change(others(), { target: { value: 'ze' } })
    expect(
      screen.getAllByRole('option').map((item) => item.textContent),
    ).toEqual(['Zé'])
    fireEvent.click(option('Zé'))
    const chip = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Zé' })
    expect(chip.checked).toBe(true)
    expect(chip.name).toBe('presentes')
    // The form heard the mark: her link to the rating mode came.
    expect(rateLink('Zé')).toBeTruthy()
    // She left the list, and the field is ready for the next.
    expect(others()).toHaveProperty('value', '')
    fireEvent.focus(others())
    expect(screen.queryByRole('option', { name: 'Zé' })).toBeNull()
  })
})

describe('attendee keyboard navigation and empty results', () => {
  it('walks the list with the arrows; Enter takes the option and never sends the form', () => {
    let sent = 0
    render(
      <form onSubmit={() => sent++}>
        <AttendeeOptions people={PEOPLE} />
      </form>,
    )
    fireEvent.keyDown(others(), { key: 'ArrowDown' })
    expect(others().getAttribute('aria-expanded')).toBe('true')
    expect(option('Iara').getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(others(), { key: 'ArrowDown' })
    fireEvent.keyDown(others(), { key: 'Enter' })
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Quim' }).checked,
    ).toBe(true)
    expect(sent).toBe(0)
    fireEvent.keyDown(others(), { key: 'ArrowDown' })
    fireEvent.keyDown(others(), { key: 'Escape' })
    expect(others().getAttribute('aria-expanded')).toBe('false')
  })

  it('says when nobody has the name, and has no combobox with nobody left', () => {
    render(<AttendeeOptions people={PEOPLE} />)
    fireEvent.change(others(), { target: { value: 'xis' } })
    expect(screen.getByText(SESSIONS.form.others.none)).toBeTruthy()
    cleanup()
    render(<AttendeeOptions people={PEOPLE} chips={['iara', 'quim']} />)
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})

describe('"Criar pessoa nova" (#971, #1156)', () => {
  const field = () =>
    screen.getByRole('textbox', {
      name: new RegExp(SESSIONS.form.addPerson.label),
    })

  it('is the last option, and opens the name field with what was typed', () => {
    const { container } = render(
      <form>
        <AttendeeOptions people={PEOPLE} add={{}} />
      </form>,
    )
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.focus(others())
    expect(screen.getAllByRole('option').at(-1)?.textContent).toBe(
      SESSIONS.form.others.create,
    )
    fireEvent.change(others(), { target: { value: 'Nina' } })
    fireEvent.click(option(SESSIONS.form.others.createNamed('Nina')))
    expect(field()).toHaveProperty('name', 'pessoa-nova')
    expect(field()).toHaveProperty('value', 'Nina')
    const button = screen.getByRole('button', {
      name: SESSIONS.form.addPerson.submit,
    })
    expect([button.getAttribute('name'), button.getAttribute('value')]).toEqual(
      ['acrescentar-pessoa', 'sim'],
    )
    expect(container.querySelector('[role="status"]')).toBeNull()
  })

  it('says who came in, and a refusal under the field over the name typed', () => {
    render(<AttendeeOptions people={PEOPLE} add={{ person: 'quim' }} />)
    expect(screen.getByRole('status').textContent).toBe(
      SESSIONS.form.addPerson.added('Quim'),
    )
    // She came back as a marked chip's place: a chip, though not selected.
    expect(screen.getByRole('checkbox', { name: 'Quim' })).toBeTruthy()
    cleanup()
    render(
      <AttendeeOptions
        people={PEOPLE}
        add={{ refusal: 'existe', typed: 'Iara' }}
      />,
    )
    expect(field()).toHaveProperty('value', 'Iara')
    expect(field().getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(PEOPLE_COPY.create.refusals.existe)).toBeTruthy()
  })

  it('says it is running while it posts', () => {
    render(
      <AttendeeOptions
        people={PEOPLE}
        add={{ refusal: 'existe', typed: 'Iara' }}
        busy
      />,
    )
    expect(
      screen.getByRole('button', { name: SESSIONS.form.addPerson.submitting }),
    ).toHaveProperty('disabled', true)
  })
})

describe('Editar Presentes of a told Sessão (#371)', () => {
  const told = {
    id: '2026-11-21-1',
    date: '2026-11-21',
    request: null,
    attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
    recommendation: [],
    open: false,
    chosen: null,
    moods: [],
    constraints: [],
    version: 1,
    toTell: false,
    additions: [],
  }

  it('posts as told, says the refusal and names the button for the correction', () => {
    const { container } = render(
      <SessionAttendees session={told} people={PEOPLE} refusal="vazio" />,
    )
    expect(new FormData(container.querySelector('form')!).get('contada')).toBe(
      'sim',
    )
    expect(screen.getByText(SESSIONS.editAttendees.refusals.vazio)).toBeTruthy()
    expect(
      screen.getByRole('button', { name: SESSIONS.editAttendees.correct }),
    ).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says the people did not load, with no form', () => {
    const { container } = render(
      <SessionAttendees session={told} people={null} />,
    )
    expect(screen.getByText(SESSIONS.unavailable)).toBeTruthy()
    expect(container.querySelector('form')).toBeNull()
  })
})
