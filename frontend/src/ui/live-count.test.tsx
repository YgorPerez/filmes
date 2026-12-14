// @vitest-environment happy-dom
// Pedir filme's live count (#1634): the line, the warning of few, and the
// form posted as she taps, the last count in italics while the next comes.
import '#/ui/mutation.fixture'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { RequestCount } from '#/content/request-count'
import { FEW_FLOOR, LiveCount, StepCount } from './live-count'
import { COUNT_PATH, countBodyOf } from './use-live-count'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const counted = (
  total: number | null,
  more: Partial<RequestCount> = {},
): RequestCount => ({ total, uncounted: [], narrowing: [], ...more })

describe('LiveCount', () => {
  it('says how many pass, and what it leaves out', () => {
    render(
      <LiveCount
        count={counted(312, { uncounted: ['services'] })}
        stale={false}
        asked={5}
        show={false}
      />,
    )

    expect(
      screen.getByText('312 filmes passam, sem contar os serviços.'),
    ).toBeTruthy()
    expect(screen.queryByText(/Sobram/u)).toBeNull()
  })

  it('warns under the floor even when the list fits, naming the steps set', () => {
    render(
      <LiveCount
        count={counted(FEW_FLOOR - 1, { narrowing: ['genero', 'tags'] })}
        stale={false}
        asked={5}
        show={false}
      />,
    )

    expect(
      screen.getByText(
        `Sobram poucos filmes: só ${FEW_FLOOR - 1}. Afrouxe Gênero ou Tags.`,
      ),
    ).toBeTruthy()
  })

  it('counts series in the singular', () => {
    render(<LiveCount count={counted(1)} stale={false} asked={3} show />)

    expect(screen.getByText('1 série passa.')).toBeTruthy()
    expect(
      screen.getByText('Sobram poucas séries: só 1, e a lista pede 3.'),
    ).toBeTruthy()
  })

  it('says nothing before the first answer, and that it could not count', () => {
    const { container, rerender } = render(
      <LiveCount count={null} stale={false} asked={5} show={false} />,
    )
    expect(container.textContent).toBe('')

    rerender(
      <LiveCount count={counted(null)} stale={false} asked={5} show={false} />,
    )
    expect(
      screen.getByText('Não deu para contar os filmes agora.'),
    ).toBeTruthy()
  })
})

describe('StepCount', () => {
  const form = (entries: [string, string][]) => {
    const data = new FormData()
    for (const [name, value] of entries) data.append(name, value)
    return data
  }

  it('posts the form a beat after a change, and keeps the last count in italics meanwhile', async () => {
    vi.useFakeTimers()
    const answers = [counted(312), counted(40)]
    const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () => Response.json(answers.shift()),
    )
    vi.stubGlobal('fetch', fetch)
    const first = form([
      ['passo', 'genero'],
      ['presentes', 'bruno'],
    ])

    const { rerender } = render(<StepCount screen="genero" data={first} />)
    await act(() => vi.advanceTimersByTimeAsync(300))

    expect(fetch).toHaveBeenCalledWith(
      COUNT_PATH,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(screen.getByText('312 filmes passam.')).toBeTruthy()

    const next = form([
      ['passo', 'genero'],
      ['presentes', 'bruno'],
      ['genero~Drama', 'so'],
    ])
    rerender(<StepCount screen="genero" data={next} />)
    expect(
      screen
        .getByText('312 filmes passam.')
        .parentElement?.getAttribute('aria-busy'),
    ).toBe('true')

    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(screen.getByText('40 filmes passam.')).toBeTruthy()
    const body = fetch.mock.calls[1]?.[1]?.body as FormData
    expect(countBodyOf(body)).toBe(countBodyOf(next))
  })

  it('asks nothing on a screen that does not narrow, nor for another screen alone', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn<() => Promise<Response>>(async () =>
      Response.json(counted(312)),
    )
    vi.stubGlobal('fetch', fetch)

    const { container } = render(
      <StepCount screen="quem" data={form([['presentes', 'bruno']])} />,
    )
    await act(() => vi.advanceTimersByTimeAsync(300))

    expect(fetch).not.toHaveBeenCalled()
    expect(container.textContent).toBe('')
    expect(countBodyOf(form([['passo', 'tempo']]))).toBe(
      countBodyOf(form([['passo', 'onde']])),
    )
  })

  it('asks Editar o pedido’s own path, and counts series for a Session of series (#1640)', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () => Response.json(counted(3)),
    )
    vi.stubGlobal('fetch', fetch)

    render(
      <StepCount
        screen="resumo"
        data={form([['presentes', 'bruno']])}
        path="/sessoes/s1/pedido/contar"
        show
      />,
    )
    await act(() => vi.advanceTimersByTimeAsync(300))

    expect(fetch).toHaveBeenCalledWith(
      '/sessoes/s1/pedido/contar',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(screen.getByText('3 séries passam.')).toBeTruthy()
  })
})
