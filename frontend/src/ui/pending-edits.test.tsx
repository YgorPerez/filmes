// @vitest-environment happy-dom
// Signing out with edits that wait (#3491): the page reads them as she leaves, and lets her go once none is left.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { newDisk, openFakeEdits } from '#/content/edits-database.fixture'
import { ownerQuery } from '#/content/owner'
import { PendingEdits } from './pending-edits'

vi.mock('#/content/edits-database', () => ({
  openEdits: () => openFakeEdits(),
}))

let disk: ReturnType<typeof newDisk>
const left = vi.fn<(event: SubmitEvent) => void>((event) =>
  event.preventDefault(),
)
beforeEach(() => {
  disk = newDisk()
  left.mockClear()
  window.addEventListener('submit', left)
  vi.stubGlobal('confirm', () => true)
  vi.spyOn(ownerQuery, 'queryFn').mockResolvedValue({
    person: 'ana',
    name: 'Ana',
    admin: false,
    email: 'ana@example.test',
  })
})
afterEach(() => {
  cleanup()
  window.removeEventListener('submit', left)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function page() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PendingEdits person="ana" />
      <form method="post" action="http://localhost:3000/auth/logout">
        <button type="submit">Sair</button>
      </form>
    </QueryClientProvider>,
  )
  return userEvent.click(screen.getByRole('button', { name: 'Sair' }))
}
const row = (person: string) => ({
  id: person,
  person,
  version: 'v1',
  // The automatic delivery leaves a conflict to her.
  conflict: 'v2',
  film: 'tt9000403',
  input: { action: 'registrar' as const },
})

test('with nothing of hers waiting, Sair goes', async () => {
  disk.edits.set('bruno', row('bruno'))
  await page()
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
})

test('with an edit of hers waiting, Sair waits for her choice and leaves none of it', async () => {
  disk.edits.set('bruno', row('bruno'))
  disk.edits.set('ana', row('ana'))
  await page()
  const discard = await screen.findByRole('button', {
    name: 'Descartar e sair',
  })
  expect(left).not.toHaveBeenCalled()
  await waitFor(() => expect(discard.matches(':disabled')).toBe(false))
  await userEvent.click(discard)
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
  expect([...disk.edits.keys()]).toEqual(['bruno'])
})
