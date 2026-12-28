// @vitest-environment happy-dom
// A panel of the TV's player in the site's remote: what it says while the TV
// has not answered.
import { useRemotePanel } from '@filmes/finder/use-remote-panel'
import type { PanelFrame } from '@filmes/finder/remote-panels'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { RemotePanel } from './tv-remote-panel'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const ask = vi.fn<(what: unknown) => void>()
function Remote({ frame }: { frame?: PanelFrame }) {
  const link = useRemotePanel(ask, frame)
  return (
    <>
      <button type="button" onClick={() => link.open('voice')}>
        Voz
      </button>
      <RemotePanel label={link.name && 'Voz'} link={link} />
    </>
  )
}
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const silent = () => screen.queryByText(/A TV não respondeu/)

it('a TV that never answers ends the wait, and a late answer still shows', async () => {
  const { rerender } = render(<Remote />)
  act(() => screen.getByText('Voz').click())
  await later(14_000)
  expect(silent()).toBeNull()
  await later(1_000)
  expect(silent()).not.toBeNull()
  const rows = [{ row: 0, label: 'Inglês' }]
  const sections = [{ title: 'Voz', rows }]
  rerender(
    <Remote
      frame={{
        type: 'panel',
        name: 'voice',
        sample: 1,
        title: 'Voz',
        sections,
      }}
    />,
  )
  expect(silent()).toBeNull()
  expect(screen.getByText('Inglês')).toBeDefined()
  await later(20_000)
  expect(silent()).toBeNull()
})

it('the arrow of a language opens its versions, and a TV from before has none', () => {
  const rows = [
    { row: 0, label: 'Inglês', versions: 1 },
    { row: 2, label: 'Espanhol' },
  ]
  const { rerender } = render(<Remote />)
  act(() => screen.getByText('Voz').click())
  rerender(
    <Remote
      frame={{
        type: 'panel',
        name: 'voice',
        sample: 1,
        title: 'Voz',
        sections: [{ title: 'Voz', rows }],
      }}
    />,
  )
  expect(screen.queryByLabelText('Versões: Espanhol')).toBeNull()
  act(() => screen.getByLabelText('Versões: Inglês').click())
  expect(ask).toHaveBeenLastCalledWith(
    expect.objectContaining({ do: 'take', sample: 1, row: 1 }),
  )
  act(() => screen.getByText('Inglês').click())
  expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ row: 0 }))
})
