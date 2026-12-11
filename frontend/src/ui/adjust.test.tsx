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

const LISTS = {
  ...GALLERY_OPTIONS,
  moods: ['leve', 'tenso'],
  moodGenres: { 'pra rir': ['Comedy'] },
}

/** The sheet, open, in a form: with the list filters or without, and with
 * its "Parecido com" section or without. */
function Open({
  lists,
  similar,
  fromStart = false,
  count,
}: {
  lists: boolean
  similar: boolean
  fromStart?: boolean
  count?: () => Promise<number>
}) {
  const panel = usePanel([POPULARITY], undefined, undefined)
  return (
    <form>
      <input type="hidden" name="climas" value="pra rir" />
      <input type="hidden" name="quantos" value="5" />
      <Adjust
        sliders={[POPULARITY]}
        tags={{ popular: [], search: async (query) => ({ query, found: [] }) }}
        panel={panel}
        lists={lists ? LISTS : null}
        initial={sessionListState({})}
        kind="film"
        count={count}
        show={!fromStart}
        fromStart={fromStart}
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
  // Only the sheet's body scrolls (#1227), once for each section there is.
  const scrolled: ScrollToOptions[] = []
  const scroll = vi
    .spyOn(Element.prototype, 'scrollTo')
    .mockImplementation((options?: ScrollToOptions | number) => {
      if (typeof options === 'object') scrolled.push(options)
    })
  const user = userEvent.setup()
  render(<Open lists similar />)
  expect(jumps()).toEqual(Object.values(ADJUST.jumps))
  for (const name of Object.values(ADJUST.jumps))
    await user.click(
      within(sheet().getByRole('navigation')).getByRole('button', { name }),
    )
  expect(scrolled).toHaveLength(Object.values(ADJUST_IDS).length)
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

it('counts the films on the foot’s button, and marks one section of the jump row (#1227, #1424)', async () => {
  render(<Open lists similar />)
  const foot = within(sheet().getByRole('contentinfo', { hidden: true }))
  expect(
    await foot.findByRole('button', { name: 'Usar filtros · 12 filmes' }),
  ).toBeTruthy()
  expect(sheet().queryByText(/12 filmes com esses filtros/u)).toBeNull()
  const marked = within(
    sheet().getByRole('navigation', { name: ADJUST.jumpsLabel }),
  )
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-current') === 'location')
  expect(marked).toHaveLength(1)
})

it('warns under the genres, with the foot’s count, when the filters take out the genre of a Clima asked (#1424, #1451)', async () => {
  render(<Open lists similar={false} />)
  const user = userEvent.setup({ delay: null })
  const warning = ADJUST.tooFew('pra rir', 'Comédia', 12, false)
  expect(warning).toBe('Você pediu pra rir: sem Comédia, sobram só 12 filmes.')
  expect(sheet().queryByText(warning)).toBeNull()
  const comedy = () => sheet().getByRole('button', { name: /^Comédia/u })
  await user.click(comedy())
  expect(sheet().queryByText(warning)).toBeNull()
  await user.click(comedy())
  expect(await sheet().findByText(warning)).toBeTruthy()
})

it('says nothing of a Clima’s genre when the filters leave many films (#1451)', async () => {
  render(<Open lists similar={false} count={async () => 10_392} />)
  const user = userEvent.setup({ delay: null })
  const comedy = () => sheet().getByRole('button', { name: /^Comédia/u })
  await user.click(comedy())
  await user.click(comedy())
  expect(
    await sheet().findByRole('button', {
      name: 'Usar filtros · 10.392 filmes',
    }),
  ).toBeTruthy()
  expect(sheet().queryByText(/Você pediu pra rir/u)).toBeNull()
})

it('Pronto closes it when there are no list filters to count', () => {
  render(<Open lists={false} similar={false} />)
  expect(sheet().getByRole('button', { name: ADJUST.done })).toBeTruthy()
})

it('Editar o pedido tints the button only once something changed (#1424)', async () => {
  render(<Open lists similar={false} fromStart />)
  const user = userEvent.setup({ delay: null })
  const button = screen.getByRole('button', { name: ADJUST.title })
  // The edit's own "lista de 5" is said, and is no change.
  expect(button.textContent).toContain(ADJUST.listOf(5))
  expect(button.className).not.toContain('bg-brand-tint')
  await user.click(button)
  await user.click(sheet().getByRole('button', { name: /^Drama/u }))
  expect(
    screen.getByRole('button', { name: ADJUST.title, hidden: true }).className,
  ).toContain('bg-brand-tint')
})
