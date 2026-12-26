// @vitest-environment happy-dom
// On a browser that entered with the Casa's password (#3679), what takes her own sign-in leads to the login; in a
// profile a Conta opened there is nobody to sign in.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vite-plus/test'
import { BORROWED_PROFILE, CHILD_LIMIT } from '#/content/profile-reasons'
import ProfileRefused from './profile-refused'

afterEach(cleanup)

const iara = { person: 'iara', name: 'Iara', borrowed: true }

async function refused(path: string, casa: string | undefined, line = false) {
  const root = createRootRoute({
    beforeLoad: () => ({ owner: { ...iara, casa } }),
  })
  const page = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () =>
      line ? (
        <ProfileRefused line={{ reason: BORROWED_PROFILE }} />
      ) : (
        <ProfileRefused reason={BORROWED_PROFILE} />
      ),
  })
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router as never} />)
  await screen.findByText(/própria conta Google/)
  return screen.queryByRole('link', { name: 'Entrar' })?.getAttribute('href')
}

test.each([false, true])('leads to the login (line: %s)', async (line) => {
  expect(await refused('/meu-gosto/conta', '/perfis?pessoa=iara', line)).toBe(
    '/entrar?voltar=%2Fmeu-gosto%2Fconta',
  )
  cleanup()
  // The login comes back to the pages it knows alone.
  expect(await refused('/voce/perfil', '/perfis?pessoa=iara', line)).toBe(
    '/entrar',
  )
  cleanup()
  expect(await refused('/meu-gosto/conta', undefined, line)).toBeUndefined()
})

test('a title over her limit asks for no login', () => {
  render(<ProfileRefused line={{ reason: CHILD_LIMIT }} />)
  expect(screen.queryByRole('link')).toBeNull()
})
