// @vitest-environment happy-dom
// The Cartaz's marks that live in the film sheet since #1533: Já vi,
// mas reveria, Nunca mais, the stars and Comentar, and what the card
// keeps of them. Apart from billboard.test.tsx, for its time ceiling.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { Billboard } from './billboard'
import { MODEL } from './billboard.fixture'
import { BILLBOARD } from './billboard.copy'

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
const text = () =>
  (document.querySelector('input[name="texto"]') as HTMLInputElement).value

describe('Já vi, mas reveria (#401)', () => {
  const unseen = { ...MODEL, request: { ...MODEL.request, unseen: true } }
  const open = async (user: ReturnType<typeof userEvent.setup>, n: number) => {
    const marks = await sheet(user, n)
    await user.click(marks.getByRole('button', { name: 'Já vi, mas reveria…' }))
    return marks
  }

  it('goes in the text, takes no Trocar and replaces that Presente’s Já vi', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={unseen} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    expect(text()).toContain('1 tt9000104 · já vi: iara · trocar: já vi\n')

    const marks = await open(user, 1)
    await user.click(marks.getByRole('button', { name: 'Iara reveria' }))
    expect(text()).toBe(
      '#cartaz 2026-11-20-iara v2\n1 tt9000104 · reveria: iara\n',
    )
    expect(pressed(card(1).getByRole('button', { name: 'Trocar' }))).toBe(false)
    expect(screen.getByText('1 Reveria')).toBeTruthy()

    await user.click(await seenAs(user, 1, 'Iara'))
    expect(text()).toContain('1 tt9000104 · já vi: iara · trocar: já vi\n')
    expect(text()).not.toContain('reveria')
  })
})

describe('the marks, Nunca mais (#400)', () => {
  const swap = (n: number) => card(n).getByRole('button', { name: 'Trocar' })
  /** The first mark of the film's sheet (#1533). */
  const never = async (user: ReturnType<typeof userEvent.setup>, n: number) =>
    (await sheet(user, n)).getByRole('button', { name: /^Nunca mais/ })

  it('marks the Trocar, says why and goes in the text in its place', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    // The Veto is said before the tap (#1043).
    const marks = await sheet(user, 2)
    expect(marks.getByText(/^Grava um Veto/)).toBeTruthy()
    await user.click(await never(user, 2))
    expect(pressed(await never(user, 2))).toBe(true)
    expect(marks.queryByText(/^Grava um Veto/)).toBeNull()
    expect(pressed(swap(2))).toBe(true)
    expect(card(2).getByText(/^Trocar marcado: nunca mais/)).toBeTruthy()
    expect(text()).toBe(
      '#cartaz 2026-11-20-iara v2\n2 tt9000105 · nunca mais\n',
    )
    // The bar's count (#1409).
    expect(screen.getByText('1 nunca mais')).toBeTruthy()

    await user.click(await never(user, 2))
    expect(pressed(swap(2))).toBe(false)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })

  it('taking the Trocar off takes the Nunca mais off too', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await never(user, 2))
    await user.click(swap(2))
    expect(pressed(await never(user, 2))).toBe(false)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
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
  it('a Já vi of one Presente stamps who saw it on the case', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    expect(
      card(1).getByText(BILLBOARD.card.seenStampWho(['Iara'])),
    ).toBeTruthy()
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
