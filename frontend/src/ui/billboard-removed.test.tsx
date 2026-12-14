// @vitest-environment happy-dom
// Trazer de volta on the Cartaz (#538): the strip lists what a tag
// Restrição took out, and a film pressed goes in the text as `trazer:`,
// is counted in the bar and comes back after a reload.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { Billboard } from './billboard'
import { CLOSED, MODEL } from './billboard.fixture'
import { emptyMarks, parseMarks, replyText } from './billboard-marks'
import { BILLBOARD } from './billboard-lines'

const SAD = 'tt9000601'
const WITH_REMOVED = {
  ...MODEL,
  removed: [
    {
      constraint: 'no_sad',
      text: '1 tirado por nada triste',
      films: [{ id: SAD, title: 'Pequenos Milagres', tag: 'triste' }],
    },
  ],
}

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const sentText = () => {
  const text = new FormData(document.querySelector('form')!).get('texto')
  return typeof text === 'string' ? text : ''
}

const bringBack = () =>
  screen.getByRole('button', { name: 'Trazer de volta Pequenos Milagres' })

describe('the strip of what a tag Restrição took out', () => {
  it('says what was taken, by which tag', () => {
    render(<Billboard billboard={WITH_REMOVED} action="/x" />)
    expect(
      screen.getByText('1 tirado por nada triste: Pequenos Milagres (triste)'),
    ).toBeTruthy()
  })

  it('a film pressed goes with Enviar as trazer, and pressing again takes it off', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={WITH_REMOVED} action="/x" />)
    await user.click(bringBack())

    expect(sentText()).toContain(`\ntrazer: ${SAD}\n`)
    const bar = screen.getByRole('region', { name: BILLBOARD.reply.bar })
    expect(within(bar).getByText('1 Trazer de volta')).toBeTruthy()

    await user.click(bringBack())
    expect(sentText()).not.toContain('trazer:')
  })

  it('comes back after a reload, only for a film the version took out', () => {
    const stored = JSON.stringify({
      ...emptyMarks(),
      bringBack: [SAD, 'tt1'],
    })
    const marks = parseMarks(stored, WITH_REMOVED)
    expect(marks.bringBack).toEqual([SAD])
    expect(replyText(WITH_REMOVED, marks)).toContain(`trazer: ${SAD}`)
  })

  it('shows nothing once the Session is closed', () => {
    render(
      <Billboard billboard={{ ...CLOSED, removed: WITH_REMOVED.removed }} />,
    )
    expect(screen.queryByText(/tirado por/)).toBeNull()
  })
})
