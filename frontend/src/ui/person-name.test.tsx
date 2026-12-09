// @vitest-environment happy-dom
// "Seu nome" (#926): what the Guia de início's question says after a post.
// The stories play the form's fields (`person-name.stories.tsx`).
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PERSON } from './person.copy'
import { GuideName } from './person-name'
import { PERSON_NAME } from './person-name.copy'

afterEach(cleanup)

it('the guide says the name was saved, or why not', () => {
  render(<GuideName slug="ana" name="Ana" notice="gravado" />)
  expect(screen.getByText(PERSON_NAME.saved)).toBeTruthy()
  cleanup()

  render(<GuideName slug="ana" name="Ana" notice="igual" />)
  expect(screen.getByText(PERSON.notices('Ana').igual)).toBeTruthy()
  cleanup()

  render(
    <GuideName slug="ana" name="Ana" notice="gravado" refusal="nome-usado" />,
  )
  expect(screen.getByText(PERSON.refusals('Ana')['nome-usado'])).toBeTruthy()
  expect(screen.queryByText(PERSON_NAME.saved)).toBeNull()
  cleanup()

  // `pedido` marks the field instead.
  render(<GuideName slug="ana" name="Ana" refusal="pedido" />)
  expect(screen.queryByText(PERSON.refusals('Ana').pedido)).toBeNull()
})
