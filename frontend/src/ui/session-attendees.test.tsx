// @vitest-environment happy-dom
// Who watches, in Nova Sessão and in Editar Presentes: a Presente checked
// below the ruler's minimum gets a link to the rating mode under the chips
// (#571, #971), and Nova Sessão makes a Pessoa in place (#971).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { AttendeeOptions, SessionAttendees } from './session-attendees'
import { PEOPLE as PEOPLE_COPY } from './people.copy'
import { SESSIONS } from './sessions.copy'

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
  })

  it('follows the chips: unchecked, her link goes; checked, it comes (#971)', () => {
    render(<AttendeeOptions people={PEOPLE} />)
    // Only the Dono is checked to start with.
    expect(rateLink('Iara')).toBeNull()
    expect(screen.getByText(SESSIONS.form.fewRatings)).toBeTruthy()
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

describe('"Mais alguém?" (#971)', () => {
  const field = () =>
    screen.getByRole('textbox', {
      name: new RegExp(SESSIONS.form.addPerson.label),
    })

  it('posts the name with its own button, apart from the Presentes', () => {
    const { container } = render(
      <form>
        <AttendeeOptions people={PEOPLE} add={{}} />
      </form>,
    )
    expect(field()).toHaveProperty('name', 'pessoa-nova')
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
    render(<AttendeeOptions people={PEOPLE} add={{}} busy />)
    expect(
      screen.getByRole('button', { name: SESSIONS.form.addPerson.submitting }),
    ).toHaveProperty('disabled', true)
  })
})
