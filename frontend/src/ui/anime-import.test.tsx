// @vitest-environment happy-dom
import {
  receiveFailures,
  type FailureReceiver,
} from '@filmes/finder/failure-report'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi, onTestFinished } from 'vite-plus/test'
import * as imports from '#/content/import-actions'
import { showScreen } from '../../test/show-screen'
import { PersonImportsScreen } from './people'
import { IMPORTS } from './screens/imports.fixture'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
test.each([
  [new TypeError('Failed to fetch private.xml'), 'network_error'],
  [new DOMException('private', 'TimeoutError'), 'timeout_error'],
  [new DOMException('private', 'AbortError'), 'operation_error'],
  [new Error('private title'), 'unknown_error'],
] as const)(
  'a failed anime preview reports only the kind of failure and lets her try again (%s)',
  async (error, code) => {
    const send = vi.fn<FailureReceiver['send']>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    vi.spyOn(imports, 'animeListMutation').mockRejectedValue(error)
    await showScreen(
      '/meu-gosto/importar',
      <PersonImportsScreen slug="bruno" page={IMPORTS} opened="imdb" />,
    )
    await userEvent.upload(
      await screen.findByLabelText('Lista de anime'),
      new File(['private title'], 'private.xml', { type: 'application/xml' }),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Ver prévia da lista' }),
    )
    await screen.findByText(/O servidor não respondeu/)
    expect(send.mock.calls).toEqual([[{ operation: 'action', code }, []]])
    expect(
      (
        screen.getByRole('button', {
          name: 'Ver prévia da lista',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false)
  },
)
