// @vitest-environment jsdom
// A Casa's page (#487): each form waits while it posts. What the pages show
// and post is in the stories' plays (`households.stories`,
// `household.stories`).
import '#/ui/mutation.fixture'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { HouseholdScreen } from './household'
import { HOUSEHOLD } from './households.fixture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('each form waits while it posts', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
  )
  render(<HouseholdScreen household={HOUSEHOLD} self="iara" />)
  const forms = [
    'Tirar Teo da Casa',
    'Pôr na Casa',
    'Renomear',
    'Excluir Casa',
  ] as const
  for (const form of forms) {
    const posting = screen.getByRole<HTMLFormElement>('form', { name: form })
    // The Pessoa to put in is chosen first: the select starts on none.
    const who = posting.querySelector('select')
    if (who) fireEvent.change(who, { target: { value: 'quim' } })
    posting.requestSubmit()
    expect(
      await within(posting).findByRole('button', { name: 'Salvando…' }),
    ).toHaveProperty('disabled', true)
  }
})
