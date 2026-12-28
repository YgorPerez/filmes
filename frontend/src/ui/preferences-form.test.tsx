// @vitest-environment happy-dom
import {
  waitFor,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import { receiveFailures } from '@filmes/finder/failure-report'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { PreferenceSelect, PreferencesForm } from './preferences-form'

const { submit, router } = vi.hoisted(() => ({
  submit: vi.fn<() => Promise<{ to: string }>>(),
  router: {
    state: { location: { pathname: '/reproducao' } },
    options: {
      context: {
        queryClient: {
          removeQueries: vi.fn<() => void>(),
          invalidateQueries: vi.fn<() => void>(),
        },
      },
    },
    invalidate: vi.fn<() => Promise<void>>(),
    clearCache: vi.fn<() => void>(),
  },
}))

vi.mock('@tanstack/react-router', () => ({
  useHydrated: () => true,
  useRouter: () => router,
}))
vi.mock('#/content/people-mutations', () => ({
  audioProfileSubmit: submit,
}))

afterEach(cleanup)

function changeQuality() {
  const said: unknown[] = []
  const stop = receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (failure) => void said.push(failure),
  })
  render(
    <PreferencesForm person="ana" label="Reprodução">
      {() => (
        <PreferenceSelect
          name="qualidade"
          label="Qualidade"
          options={[
            ['1080', '1080p'],
            ['720', '720p'],
          ]}
          defaultValue="1080"
        />
      )}
    </PreferencesForm>,
  )
  fireEvent.change(screen.getByLabelText('Qualidade'), {
    target: { value: '720' },
  })
  return { said, stop }
}

it('says that a choice was not saved, and leaves why (#5057)', async ({
  onTestFinished,
}) => {
  submit.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const { said, stop } = changeQuality()
  onTestFinished(stop)
  await screen.findByText(/Não foi possível salvar/)
  expect(said).toContainEqual({
    operation: 'action',
    error: new TypeError('Failed to fetch'),
  })
})

it('keeps a confirmed choice and reports a failed page refresh (#4814)', async ({
  onTestFinished,
}) => {
  const refresh = Promise.withResolvers<void>()
  router.invalidate.mockReturnValueOnce(refresh.promise)
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  const { said, stop } = changeQuality()
  onTestFinished(stop)
  await screen.findByText('Preferências salvas.')
  const error = new TypeError('Failed to fetch')
  refresh.reject(error)
  await waitFor(() => expect(said).toEqual([{ operation: 'page', error }]))
  expect(screen.getByRole('status').textContent).toBe('Preferências salvas.')
  expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('720')
  expect(screen.queryByRole('alert')).toBeNull()
})
