// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { receiveFailures } from '@filmes/finder/failure-report'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { PreferenceSelect, PreferencesForm } from './preferences-form'

vi.mock('@tanstack/react-router', () => ({
  useHydrated: () => true,
  useRouter: () => ({}),
}))
vi.mock('#/content/people-mutations', () => ({
  audioProfileSubmit: () => Promise.reject(new TypeError('Failed to fetch')),
}))

afterEach(cleanup)

it('says that a choice was not saved, and leaves why (#5057)', async () => {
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
  await screen.findByText(/Não foi possível salvar/)
  expect(said).toContainEqual({
    operation: 'action',
    error: new TypeError('Failed to fetch'),
  })
  stop()
})
