// @vitest-environment happy-dom
// Who watches, in Nova Sessão and in Editar Presentes: a Presente below the
// ruler's minimum gets a link to the rating mode next to her name (#571).
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { AttendeeOptions, SessionAttendees } from './session-attendees'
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
  it('links each Presente below the minimum to the rating mode, and no one else', () => {
    render(<AttendeeOptions people={PEOPLE} />)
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
    expect(rateLink('Iara')).toBeTruthy()
    expect(rateLink('Quim')).toBeNull()
  })
})
