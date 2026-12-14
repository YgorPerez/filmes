// @vitest-environment happy-dom
// The Cartaz's marks that live in the film sheet since #1533: the stars
// and Comentar (Nunca mais and Já vi, mas reveria are only the swipe's
// since #1542), and what the card keeps of them. Apart from billboard.test.tsx, for its time ceiling.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { Billboard } from './billboard'
import { MODEL } from './billboard.fixture'
import { BILLBOARD } from './billboard-lines'

/** The card whose film's sheet is open, if any. */
let sheetOf: number | null = null

beforeEach(() => {
  localStorage.clear()
  sheetOf = null
})
afterEach(cleanup)

const cards = () => screen.getAllByRole('article')
const card = (n: number) => within(cards()[n - 1]!)
const pressed = (button: HTMLElement) =>
  button.getAttribute('aria-pressed') === 'true'
/** Someone's option in film `n`'s Já vi sheet, opened first (#1409). */
async function seenAs(
  user: ReturnType<typeof userEvent.setup>,
  n: number,
  name: string,
) {
  if (card(n).queryByRole('dialog') === null)
    await user.click(card(n).getByRole('button', { name: /^Já vi( · \d+)?$/ }))
  return within(card(n).getByRole('dialog')).getByRole('button', { name })
}
/** Film `n`'s sheet (#1533), opened by its "Fatos de cada um" first; the
 * marks that left the card (Nunca mais, the stars, reveria, Comentar) are
 * on top of it. Another film's sheet closes first. */
async function sheet(user: ReturnType<typeof userEvent.setup>, n: number) {
  const open = () => screen.getByRole('dialog', { name: 'Filme' })
  if (sheetOf !== null && sheetOf !== n) {
    await user.click(within(open()).getByRole('button', { name: 'Fechar' }))
    sheetOf = null
  }
  if (sheetOf === null) {
    await user.click(
      card(n).getByRole('button', { name: /^Fatos de cada um sobre/ }),
    )
    sheetOf = n
  }
  return within(open())
}
const text = () => {
  const value = new FormData(document.querySelector('form')!).get('texto')
  return typeof value === 'string' ? value : ''
}

describe('only the swipe says Já vi, mas reveria and Nunca mais (#1542)', () => {
  it('the film’s sheet has the stars and Comentar, no Nunca mais nor reveria', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    const marks = await sheet(user, 1)
    expect(marks.queryByRole('button', { name: /^Nunca mais/ })).toBeNull()
    expect(marks.queryByRole('button', { name: /reveria/ })).toBeNull()
    expect(marks.getByRole('button', { name: '3 de 5' })).toBeTruthy()
    expect(marks.getByRole('button', { name: 'Comentar' })).toBeTruthy()
  })

  it('drops a saved Painel, Nunca mais or reveria when the marks come back', () => {
    const [first, second] = MODEL.films
    localStorage.setItem(
      `filmes-cartaz:${MODEL.session}:v${MODEL.version}`,
      JSON.stringify({
        addition: '',
        moods: null,
        panel: { popularity: 4 },
        films: {
          [first!.id]: { rewatch: ['iara'], stars: 4 },
          [second!.id]: { never: true, swap: true, swapWhy: 'never' },
        },
      }),
    )
    render(<Billboard billboard={MODEL} action="/x" />)
    // Only the stars, whose control is still in the sheet.
    expect(text()).toBe(
      '#cartaz 2026-11-20-iara v2\n1 tt9000104 · estrelas: 4\n',
    )
  })
})

describe('the marks, comments and stars', () => {
  it('the comment opens from Comentar, focused, and stays open with text', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    const marks = await sheet(user, 1)
    expect(screen.queryByLabelText('comentário sobre o filme 1')).toBeNull()
    const open = marks.getByRole('button', { name: 'Comentar' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    await user.click(open)
    const box = screen.getByLabelText('comentário sobre o filme 1')
    expect(document.activeElement).toBe(box)
    await user.type(box, 'curto')
    expect(text()).toContain('1 tt9000104 · comentário: curto\n')
    expect(marks.queryByRole('button', { name: 'Comentar' })).toBeNull()
  })

  it('the same star again takes the stars off', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    const three = (await sheet(user, 1)).getByRole('button', { name: '3 de 5' })
    await user.click(three)
    expect(three.getAttribute('aria-pressed')).toBe('true')
    await user.click(three)
    expect(three.getAttribute('aria-pressed')).toBe('false')
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })
})

describe('the marks, what the card keeps of them (#272)', () => {
  it('a Já vi of one Presente stamps who saw it on the case once it has her Nota (#1542)', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    expect(
      card(1).queryByText(BILLBOARD.card.seenStampWho(['Iara'])),
    ).toBeNull()
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
    await user.click(card(1).getByRole('button', { name: 'Nota 7' }))
    expect(
      card(1).getByText(BILLBOARD.card.seenStampWho(['Iara'])),
    ).toBeTruthy()
    expect(text()).toContain('1 tt9000104 · já vi: iara=7')
  })

  it('the stars of an earlier version fill the controls, never a second row (#272)', async () => {
    const user = userEvent.setup()
    const [hours, salt] = MODEL.films
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [
            { ...hours!, notes: { stars: 4, comments: ['lindo'] } },
            salt!,
          ],
        }}
        action="/x"
      />,
    )
    expect(card(1).queryByRole('img', { name: /estrelas/u })).toBeNull()
    expect(card(1).getByText(BILLBOARD.card.notesComments)).toBeTruthy()
    const marks = await sheet(user, 1)
    expect(pressed(marks.getByRole('button', { name: '4 de 5' }))).toBe(true)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
    await user.click(marks.getByRole('button', { name: '5 de 5' }))
    expect(text()).toContain('1 tt9000104 · estrelas: 5\n')
  })
})
