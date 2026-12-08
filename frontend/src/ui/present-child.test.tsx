// @vitest-environment happy-dom
// "Por causa de" (#1116): the child Restrição for the youngest child
// marked on the form, checked unless the night had it off, following the
// Presentes as the Dono marks them.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PresentChild } from './present-child'
import { youngestPresent } from './youngest-present'

afterEach(cleanup)

const PEOPLE = [
  { person: 'bruno', name: 'Bruno' },
  { person: 'teo', name: 'Teo', childAge: 9 },
  { person: 'luna', name: 'Luna', childAge: 6 },
]

function Form({ selected, off }: { selected: string[]; off?: boolean }) {
  return (
    <form aria-label="nova">
      {PEOPLE.map((p) => (
        <label key={p.person}>
          <input
            type="checkbox"
            name="presentes"
            value={p.person}
            defaultChecked={selected.includes(p.person)}
          />
          {p.name}
        </label>
      ))}
      <PresentChild people={PEOPLE} selected={selected} off={off} />
    </form>
  )
}

const box = () => screen.queryByRole('checkbox', { name: /Criança de/ })

it('names the youngest child marked, checked', () => {
  render(<Form selected={['bruno', 'teo', 'luna']} />)
  expect(box()).toMatchObject({ checked: true, value: '6' })
  expect(screen.getByText(/por causa de Luna/)).toBeTruthy()
})

it('comes unchecked when the night had it off', () => {
  render(<Form selected={['teo']} off />)
  expect(box()).toMatchObject({ checked: false, value: '9' })
})

it('follows the Presentes the Dono marks', () => {
  render(<Form selected={['bruno']} />)
  expect(box()).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Teo' }))
  expect(box()).toMatchObject({ value: '9' })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Teo' }))
  expect(box()).toBeNull()
})

it('a tie goes to the first offered', () => {
  expect(
    youngestPresent(
      [
        { person: 'a', name: 'A', childAge: 5 },
        { person: 'b', name: 'B', childAge: 5 },
      ],
      ['b', 'a'],
    ),
  ).toEqual({ age: 5, name: 'A' })
})

it('outside a form keeps the Presentes it was given; a baby only gets free films', () => {
  render(
    <PresentChild
      people={[{ person: 'bia', name: 'Bia', childAge: 0 }]}
      selected={['bia']}
    />,
  )
  expect(
    screen.getByRole('checkbox', { name: 'Com criança: só filmes livres' }),
  ).toMatchObject({ checked: true, value: '0' })
})
