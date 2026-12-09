// @vitest-environment happy-dom
// "Ajustar" as a sheet of sections (#1158): one level of titles under the
// sheet's, the filter groups a step under theirs, and a jump row to each
// section there is.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { Adjust, AdjustSection } from './adjust'
import { ADJUST_IDS } from './request-summary'
import { ADJUST } from './adjust.copy'
import { usePanel } from './dj-panel'
import { DJ_PANEL } from './dj-panel.copy'
import { POPULARITY } from './dj-panel.fixture'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { sessionListState } from './session-list-state'

vi.mock('#/content/sessions', () => ({
  readSessionFilterCount: vi.fn<() => Promise<number>>(async () => 12),
}))

afterEach(cleanup)

const LISTS = { ...GALLERY_OPTIONS, moods: ['leve', 'tenso'] }

/** The sheet, open, in a form: with the list filters or without, and with
 * its "Parecido com" section or without. */
function Open({ lists, similar }: { lists: boolean; similar: boolean }) {
  const panel = usePanel([POPULARITY], undefined, undefined)
  return (
    <form>
      <Adjust
        sliders={[POPULARITY]}
        tags={{ popular: [], search: async (query) => ({ query, found: [] }) }}
        panel={panel}
        lists={lists ? LISTS : null}
        initial={sessionListState({})}
        kind="film"
        show
        similar={
          similar && (
            <AdjustSection id={ADJUST_IDS.similar} title="Parecido">
              <p>busca</p>
            </AdjustSection>
          )
        }
        constraints={
          <AdjustSection id={ADJUST_IDS.constraints} title="Restrições">
            <p>limites</p>
          </AdjustSection>
        }
      />
    </form>
  )
}

const sheet = () =>
  within(screen.getByRole('dialog', { name: ADJUST.title, hidden: true }))

const jumps = () =>
  within(sheet().getByRole('navigation', { name: ADJUST.jumpsLabel }))
    .getAllByRole('button')
    .map((button) => button.textContent)

it('titles each section once, a level under the sheet’s, and the filter groups a level under theirs', () => {
  render(<Open lists similar />)
  const titles = (level: number) =>
    sheet()
      .getAllByRole('heading', { level })
      .map((heading) => heading.textContent)
  expect(titles(2)).toEqual([ADJUST.title])
  expect(titles(3)).toEqual([
    DJ_PANEL.title,
    ADJUST.filters,
    'Parecido',
    ADJUST.people,
    'Restrições',
  ])
  // A group of the Filtros section is under it; who made the film is a
  // section by itself.
  expect(titles(4)).toContain('Gênero')
  expect(titles(4)).not.toContain(ADJUST.people)
})

it('jumps to each section there is, and names no section the sheet lacks', async () => {
  const scrolled: string[] = []
  const scroll = vi
    .spyOn(Element.prototype, 'scrollIntoView')
    .mockImplementation(function (this: Element) {
      scrolled.push(this.id)
    })
  const user = userEvent.setup()
  render(<Open lists similar />)
  expect(jumps()).toEqual(Object.values(ADJUST.jumps))
  for (const name of Object.values(ADJUST.jumps))
    await user.click(
      within(sheet().getByRole('navigation')).getByRole('button', { name }),
    )
  expect(scrolled).toEqual(Object.values(ADJUST_IDS))
  cleanup()
  // Without the list filters (the engine gave none), neither they nor the
  // people have a section; a section the screen left out is not scrolled to.
  render(<Open lists={false} similar={false} />)
  expect(jumps()).toEqual([
    ADJUST.jumps.panel,
    ADJUST.jumps.similar,
    ADJUST.jumps.constraints,
  ])
  scrolled.length = 0
  await user.click(
    within(sheet().getByRole('navigation')).getByRole('button', {
      name: ADJUST.jumps.similar,
    }),
  )
  expect(scrolled).toEqual([])
  scroll.mockRestore()
})
