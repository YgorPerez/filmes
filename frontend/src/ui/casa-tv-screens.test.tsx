// @vitest-environment happy-dom
// `/tv` and the way to it on a browser that is in a Casa, or in none yet (#4068).
import {
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test } from 'vite-plus/test'
import { TvPairingScreen } from './household'
import { HouseholdLoginForm, Login } from './login'
import { HOUSEHOLDS } from './screens/household-samples.fixture'

afterEach(cleanup)

const draw = (page: ReactNode) =>
  render(
    <RouterContextProvider
      router={createRouter({ routeTree: createRootRoute() })}
    >
      {page}
    </RouterContextProvider>,
  )
const BACK = '/tv?codigo=ABCDEFGH'

test('a browser of the Casa confirms with no Casa to choose', () => {
  const [casa] = HOUSEHOLDS!
  const { container } = draw(
    <TvPairingScreen
      inCasa
      households={[casa!]}
      code="ABCDEFGH"
      error={undefined}
    />,
  )
  expect(screen.getByText(casa!.name)).toBeDefined()
  expect(container.querySelector('[name=casa]')).toBeNull()
  expect(
    container.querySelector<HTMLInputElement>('[name=codigo]')?.value,
  ).toBe('ABCDEFGH')
  expect(screen.queryByText(/escolha a Casa/)).toBeNull()
  // It cannot disconnect the TV, and is not told that it can.
  expect(screen.queryByText(/Ajustes técnicos/)).toBeNull()
  expect(screen.getByText(/Se a senha da Casa mudar/)).toBeDefined()
})

test('signed out, both ways in lead back to the code', () => {
  draw(<Login refusal={undefined} back={BACK} />)
  const kept = encodeURIComponent(BACK)
  const ways = screen
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
  expect(ways).toContain('/perfis?voltar=' + kept)
  expect(
    ways.some((to) => to?.startsWith('/auth/google') && to.includes(kept)),
  ).toBe(true)
  cleanup()
  const { container } = draw(<HouseholdLoginForm back={BACK} />)
  expect(
    container.querySelector<HTMLInputElement>('[name=voltar]')?.value,
  ).toBe(BACK)
})
