// @vitest-environment happy-dom
// The frame of a long section of a title's page (#4517): when it asks for its list, and what it says when the list does
// not come. How it looks and its height are in `preview-section.stories.tsx`.
import { readFailed, receiveFailures } from '@filmes/finder/failure-report'
import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { PreviewCard, PreviewSection } from './preview-section'
import { stubSight } from './sight.fixture'

const ask = vi.fn<() => Promise<readonly string[]>>()
let sight: ReturnType<typeof stubSight>

beforeEach(() => {
  sight = stubSight()
  ask.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const FAILED = 'Não deu para carregar os lugares.'

type Given = { failed?: string; enabled?: boolean }

const Section = ({ failed, enabled }: Given) => (
  <PreviewSection
    id="lugares"
    words={{ title: 'Lugares', failed }}
    query={queryOptions({
      queryKey: ['lugares'],
      queryFn: () => ask().catch(readFailed),
      enabled,
    })}
    card={{ width: 'w-40', height: 'h-24' }}
    sheet={(places) => <p>Todos: {places.join(', ')}</p>}
  >
    {(places) =>
      places.map((place) => <PreviewCard key={place}>{place}</PreviewCard>)
    }
  </PreviewSection>
)

function open(given: Given = { failed: FAILED }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <Section {...given} />
    </QueryClientProvider>,
  )
}

test('asks for nothing far from the screen, and once when it was reached', async () => {
  ask.mockResolvedValue(['Ilha', 'Farol'])
  open()
  await sight(false)
  expect(screen.getByRole('region', { name: 'Lugares' }).id).toBe('lugares')
  expect(ask).not.toHaveBeenCalled()
  await sight(true)
  await screen.findByText('Ilha')
  await sight(false)
  await sight(true)
  expect(ask).toHaveBeenCalledOnce()
})

test('Back to the window or the network asks nothing more', async () => {
  ask.mockResolvedValue(['Ilha'])
  open()
  await sight(true)
  await screen.findByText('Ilha')
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
  })
  expect(ask).toHaveBeenCalledOnce()
})

test('a list that fails says so, leaves its cause, and comes when she asks again', async () => {
  const failures: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => failures.push(failure),
  })
  const error = new TypeError('no answer')
  ask.mockRejectedValueOnce(error)
  open()
  await sight(true)
  expect((await screen.findByRole('alert')).textContent).toBe(FAILED)
  expect(failures).toEqual([{ operation: 'page', error }])
  expect(screen.queryByRole('button', { name: /Ver tudo/ })).toBeNull()

  ask.mockResolvedValue(['Ilha'])
  const again = screen.getByRole('button', { name: 'Tentar de novo' })
  again.focus()
  fireEvent.click(again)
  const card = await screen.findByText('Ilha')
  // She is still in the section by the keyboard.
  expect(document.activeElement?.contains(card)).toBe(true)
  expect(document.activeElement).not.toBe(document.body)
  stop()
})

test('a section that came with nothing goes away', async () => {
  ask.mockResolvedValue([])
  open()
  await sight(true)
  await waitFor(() => expect(screen.queryByRole('region')).toBeNull())
})

test('one with no words for a failure goes away, and its cause is told', async () => {
  const failures: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => failures.push(failure),
  })
  ask.mockRejectedValue(new TypeError('no answer'))
  open({})
  await sight(true)
  await waitFor(() => expect(screen.queryByRole('region')).toBeNull())
  expect(failures).toHaveLength(1)
  stop()
})

test('a held list is not asked for, near as it is', async () => {
  open({ failed: FAILED, enabled: false })
  await sight(true)
  expect(ask).not.toHaveBeenCalled()
})
