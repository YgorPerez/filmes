// @vitest-environment happy-dom
// Idade (#1116): the year she was born, posted as `nascimento`, and a
// button to take it out once set.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { ChildAgeSlip } from './person-child-age'
import { PERSON_CHILD_AGE } from './person-child-age.copy'

afterEach(cleanup)

const fieldsOf = (button: string) =>
  Object.fromEntries(
    new FormData(screen.getByRole('button', { name: button }).closest('form')!),
  )

it('asks the year, with no age said before one is set', () => {
  render(<ChildAgeSlip slug="teo" name="Teo" />)
  expect(fieldsOf(PERSON_CHILD_AGE.save)).toEqual({
    acao: 'nascimento',
    ano: '',
  })
  expect(
    screen.queryByRole('button', { name: PERSON_CHILD_AGE.remove }),
  ).toBeNull()
})

it('says her age and takes the year out', () => {
  render(<ChildAgeSlip slug="teo" name="Teo" birthYear={2016} age={9} />)
  expect(screen.getByText(PERSON_CHILD_AGE.age('Teo', 9))).toBeTruthy()
  expect(fieldsOf(PERSON_CHILD_AGE.save)).toMatchObject({ ano: '2016' })
  expect(fieldsOf(PERSON_CHILD_AGE.remove)).toMatchObject({
    acao: 'nascimento',
    tirar: 'sim',
  })
})

it('says when she is grown', () => {
  render(<ChildAgeSlip slug="teo" name="Teo" birthYear={2000} age={null} />)
  expect(screen.getByText(PERSON_CHILD_AGE.grown('Teo'))).toBeTruthy()
})

it('says a baby and a one-year-old in words', () => {
  expect(PERSON_CHILD_AGE.age('Bia', 0)).toMatch(/menos de 1 ano/)
  expect(PERSON_CHILD_AGE.age('Bia', 1)).toMatch(/tem 1 ano\./)
})
