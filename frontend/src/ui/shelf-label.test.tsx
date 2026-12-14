// @vitest-environment happy-dom
// The shelf label and its yellow papers: the items with a dot between them,
// in a row or on one cut line, what a screen reader hears, the tag beside
// it, and each paper in the hand's size.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vite-plus/test'
import { NewSessionLink, NightRequest } from './session-parts'
import { HandNote, ShelfLabel } from './shelf-label'

afterEach(cleanup)

test('a label reads its items, or the words it is given, with a tag', () => {
  render(<ShelfLabel items={['Leve', 'Até 2h']} note="algo leve" tag="v2" />)
  expect(screen.getByRole('img', { name: 'Leve · Até 2h' })).toBeTruthy()
  expect(screen.getByText('v2')).toBeTruthy()
  expect(screen.getByText('algo leve').className).toContain('text-hand')
  expect(screen.getByText('algo leve').className).toContain('font-hand')
  cleanup()
  render(
    <ShelfLabel
      items={['Leve', 'Até 2h']}
      label="Leve, até duas horas"
      single
      compact
      added={['com a Iara']}
    />,
  )
  const label = screen.getByRole('img', { name: 'Leve, até duas horas' })
  expect(label.querySelector('p')?.className).toContain('truncate')
  expect(label.querySelector('p')?.className).toContain('text-shelf-compact')
  const paper = screen.getByText('+ com a Iara')
  expect(paper.className).toContain('text-hand-compact')
  expect(paper.className).toContain('rotate-[1.5deg]')
})

test('a narrow paper is compact only on a phone', () => {
  render(<HandNote compact="narrow">só filmes leves</HandNote>)
  const paper = screen.getByText('só filmes leves')
  expect(paper.className).toContain('min-[560px]:text-hand')
  expect(paper.className).toContain('-rotate-2')
})

test('a request with no items is its papers alone, and nothing without them', () => {
  const { container } = render(<NightRequest items={[]} note={null} />)
  expect(container.innerHTML).toBe('')
  render(<NightRequest items={[]} note="algo leve" added={['sem terror']} />)
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.getByText('algo leve')).toBeTruthy()
  expect(screen.getByText('anotação: “sem terror”')).toBeTruthy()
  cleanup()
  render(<NightRequest items={[]} note={null} added={['sem terror']} />)
  expect(screen.queryByText('algo leve')).toBeNull()
  expect(screen.getByText('anotação: “sem terror”')).toBeTruthy()
})

test('the outline link to a new Session, beside an orange button', () => {
  render(<NewSessionLink quiet>Nova Sessão</NewSessionLink>)
  expect(
    screen.getByRole('link', { name: 'Nova Sessão' }).getAttribute('href'),
  ).toBe('/sessoes/nova')
})
