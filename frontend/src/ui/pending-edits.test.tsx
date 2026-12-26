// @vitest-environment happy-dom
// Signing out with edits (#3491) or Notas (#3490) that wait: the page reads them as she leaves, and lets her go once
// none is left, or once she knows what may be.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { newDisk, openFakeEdits } from '#/content/edits-database.fixture'
import { ownerQuery } from '#/content/owner'
import { PendingEdits } from './pending-edits'
import { loadDraft, saveDraft } from './rating-draft'

vi.mock('#/content/edits-database', () => ({
  openEdits: () => openFakeEdits(),
}))

const rate = vi.hoisted(() =>
  vi.fn<(address: string, form: FormData) => Promise<object>>(),
)
vi.mock('#/content/people-mutations', () => ({ rateSubmit: rate }))

let disk: ReturnType<typeof newDisk>
const left = vi.fn<(event: SubmitEvent) => void>((event) =>
  event.preventDefault(),
)
beforeEach(() => {
  localStorage.clear()
  disk = newDisk()
  rate.mockReset().mockResolvedValue({ to: '/gosto/notas?feito=1' })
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

function page(Edits = PendingEdits) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Edits person="ana" />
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

const press = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }))
/** What of hers is on the device: `openStorage` leaves a key that says nothing. */
const kept = () =>
  Object.keys(localStorage).filter((key) => key !== 'filmes-cartaz:probe')

test('where the edits cannot be read, Sair says that hers may stay, and she decides', async () => {
  vi.resetModules()
  disk.refuses.open = new DOMException('', 'UnknownError')
  const { PendingEdits: Fresh } = await import('./pending-edits')
  await page(Fresh)
  await screen.findByText(/pode haver uma alteração sua/i)
  expect(left).not.toHaveBeenCalled()
  await press('Sair assim mesmo')
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
})

const film = { title: 'Duna', year: 2021, rating: 8 }
const draft = { ratings: {}, skipped: ['tt2'], sent: [], history: ['tt2'] }

test('the Notas not saved hold Sair, and leave only if she says so', async () => {
  saveDraft('ana', { ...draft, ratings: { tt1: film } })
  await page()
  await screen.findByText('1 nota sua ainda não foi salva.')
  await press('Cancelar')
  expect(left).not.toHaveBeenCalled()
  expect(loadDraft('ana').ratings).toEqual({ tt1: film })

  await press('Sair')
  await press('Descartar e sair')
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
  expect(kept()).toEqual([])
  expect(rate).not.toHaveBeenCalled()
})

test('with no Nota in it, the draft leaves with her and nothing is asked', async () => {
  saveDraft('ana', draft)
  saveDraft('bruno', draft)
  await page()
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
  expect(kept()).toEqual(['filmes-notas:bruno'])
})

test('edits and Notas are one question', async () => {
  disk.edits.set('ana', row('ana'))
  saveDraft('ana', { ...draft, ratings: { tt1: film, tt3: film } })
  await page()
  await screen.findByText('2 notas suas ainda não foram salvas.')
  const discard = await screen.findByRole('button', {
    name: 'Descartar e sair',
  })
  await waitFor(() => expect(discard.matches(':disabled')).toBe(false))
  await userEvent.click(discard)
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
  expect(disk.edits.size).toBe(0)
  expect(kept()).toEqual([])
})

test('Enviar e sair saves the Notas, and refused she stays with them', async () => {
  vi.stubGlobal('alert', vi.fn<() => void>())
  rate.mockResolvedValueOnce({ to: '/gosto/notas?erro=indisponivel' })
  saveDraft('ana', { ...draft, ratings: { tt1: film } })
  await page()
  await press('Enviar e sair')
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  expect(left).not.toHaveBeenCalled()
  expect(loadDraft('ana').ratings).toEqual({ tt1: film })

  await press('Enviar e sair')
  await waitFor(() => expect(left).toHaveBeenCalledTimes(1))
  expect([...rate.mock.calls.at(-1)![1]]).toEqual([['nota.tt1', '8']])
  expect(kept()).toEqual([])
})

test('an edit whose Conta is not confirmed is not left behind as if it were unknown', async () => {
  vi.resetModules()
  disk.refuses.open = new DOMException('', 'UnknownError')
  localStorage.setItem('finder.edits.v1.ana', JSON.stringify(row('ana')))
  const { ownerQuery: fresh } = await import('#/content/owner')
  vi.spyOn(fresh, 'queryFn').mockResolvedValue(null)
  const { PendingEdits: Fresh } = await import('./pending-edits')
  await page(Fresh)
  await screen.findByText(/pode haver uma alteração sua/i)
  await screen.findByText(/confirme sua Conta/)
  expect(screen.queryByRole('button', { name: 'Sair assim mesmo' })).toBeNull()
  const discard = screen.getByRole('button', { name: 'Descartar e sair' })
  expect(discard.matches(':disabled')).toBe(true)
})
