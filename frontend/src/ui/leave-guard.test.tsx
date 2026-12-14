// @vitest-environment happy-dom
// Leaving with changes not saved (#968): an app link to another page asks
// first, a link to the same page does not, and nothing asks once the
// piece says it holds nothing.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { useLeaveQuestion } from './leave-guard'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The browser's question, answered `answer`. */
function answering(answer: boolean) {
  const confirm = vi.fn<(question: string) => boolean>(() => answer)
  vi.stubGlobal('confirm', confirm)
  return confirm
}

let unsaved = true

function Editor() {
  const onUnsaved = useLeaveQuestion('Sair sem salvar?')
  useEffect(() => onUnsaved(unsaved))
  // The app's routes are typed; these test ones go through the history,
  // where the router's blockers listen too.
  const { history } = useRouter()
  return (
    <>
      <button type="button" onClick={() => history.push('/editor?filtro=x')}>
        Filtrar
      </button>
      <button type="button" onClick={() => history.push('/outra')}>
        Sair
      </button>
    </>
  )
}

function routerAt() {
  const root = createRootRoute({ component: Outlet })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/editor',
        component: Editor,
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/outra',
        component: () => <p>Outra página</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/editor'] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

it('asks before an app link leaves the page, and staying stays', async () => {
  unsaved = true
  const confirm = answering(false)
  const router = routerAt()

  await userEvent.click(await screen.findByRole('button', { name: 'Filtrar' }))
  await waitFor(() =>
    expect(router.state.location.href).toBe('/editor?filtro=x'),
  )
  expect(confirm).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  expect(confirm).toHaveBeenCalledWith('Sair sem salvar?')
  expect(router.state.location.pathname).toBe('/editor')

  confirm.mockReturnValue(true)
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  expect(await screen.findByText('Outra página')).toBeTruthy()
})

it('leaves without asking when nothing is unsaved', async () => {
  unsaved = false
  const confirm = answering(true)
  routerAt()

  await userEvent.click(await screen.findByRole('button', { name: 'Sair' }))
  expect(await screen.findByText('Outra página')).toBeTruthy()
  expect(confirm).not.toHaveBeenCalled()
})
