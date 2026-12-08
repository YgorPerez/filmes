// @vitest-environment happy-dom
// A scrolling segmented track (#1098): it opens with the current view in
// sight and fades at the edge that hides more views, as it scrolls.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { SegmentedLinks } from './segmented-links'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Lays the track out `width` wide over `content` of views, each `view`
 * wide side by side. */
function layout(width: number, content: number, view: number) {
  const box = (name: keyof HTMLElement, value: (el: HTMLElement) => number) =>
    vi
      .spyOn(HTMLElement.prototype, name as 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return value(this)
      })
  box('clientWidth', () => width)
  box('scrollWidth', () => content)
  box('offsetWidth', () => view)
  box(
    'offsetLeft',
    (el) => [...(el.parentElement?.children ?? [])].indexOf(el) * view,
  )
}

const OPTIONS = ['Notas', 'Já vistos', 'Vetos', 'Ajustes', 'Contas', 'Mais']

const links = (current: number) => (
  <SegmentedLinks
    label="Meu gosto"
    scroll
    options={OPTIONS.map((label, i) => ({
      href: `?aba=${i}`,
      label,
      current: i === current,
    }))}
  />
)

const track = () => screen.getByRole('navigation', { name: 'Meu gosto' })

it('scrolls the current view into sight and fades the edges that hide more', () => {
  layout(200, 600, 100)
  render(links(3))
  // Ajustes ends at 400: the track scrolls 200 to show it.
  expect(track().scrollLeft).toBe(200)
  expect(track().dataset.more).toBe('both')
  expect(track().style.maskImage).toContain('to right')
})

it('follows the scroll to the end and back to the start', () => {
  layout(200, 600, 100)
  render(links(0))
  expect(track().dataset.more).toBe('end')
  act(() => {
    track().scrollLeft = 400
    fireEvent.scroll(track())
  })
  expect(track().dataset.more).toBe('start')
})

it('has no fade when every view fits', () => {
  layout(600, 600, 100)
  render(links(5))
  expect(track().dataset.more).toBeUndefined()
  expect(track().style.maskImage).toBe('')
})
