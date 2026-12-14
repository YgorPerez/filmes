import { AppLink } from './ds/button'
// @vitest-environment happy-dom
import { RouterContextProvider } from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { getRouter } from '#/router'

afterEach(cleanup)

it('preloads app pages on focus and leaves server endpoints to the browser', async () => {
  const router = getRouter()
  const preload = vi.spyOn(router, 'preloadRoute').mockResolvedValue(undefined)
  render(
    <RouterContextProvider router={router}>
      <AppLink href="/explorar">Explorar</AppLink>
      <AppLink href="/meus-dados.zip">Dados</AppLink>
      <AppLink href="/auth/google">Google</AppLink>
      <AppLink href="/saude">Saúde</AppLink>
      <AppLink href="/u/bruno/retrospectiva/2025/imagem.png">Imagem</AppLink>
      <AppLink href="/trakt/conectar">Trakt</AppLink>
    </RouterContextProvider>,
  )
  for (const name of ['Dados', 'Google', 'Saúde', 'Imagem', 'Trakt'])
    fireEvent.focus(screen.getByRole('link', { name }))
  expect(preload).not.toHaveBeenCalled()
  fireEvent.focus(screen.getByRole('link', { name: 'Explorar' }))
  await waitFor(() => expect(preload).toHaveBeenCalledOnce())
})
