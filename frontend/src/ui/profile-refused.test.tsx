// @vitest-environment happy-dom
// A page of the site in a browser whose profile changed (#3677): what it says
// of itself on each request, and what she reads when the site refuses.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { siteFetch } from '@filmes/finder/web-profile'
import { ProfileRefusals } from './profile-refusals'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset['profile']
})

/** The site refuses each request, `reason` why. */
function refusing(reason: string) {
  const asked: Request[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push(new Request(new URL(url, 'https://finder.example'), init))
    return Response.json(
      { error: reason },
      { status: 403, headers: { 'x-finder-refused': reason } },
    )
  })
  return asked
}

it('names whose page asks, and says that nothing was written', async () => {
  document.documentElement.dataset['profile'] = 'teo'
  const asked = refusing('other_profile')
  render(<ProfileRefusals />)
  await siteFetch('/api/tv/posicao', { method: 'POST', body: '{}' })
  expect(asked[0]!.headers.get('x-finder-profile')).toBe('teo')
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Nada foi gravado aqui.',
  )
  const reload = vi.fn<() => void>()
  vi.spyOn(window.location, 'reload').mockImplementation(reload)
  fireEvent.click(screen.getByRole('button', { name: 'Recarregar a página' }))
  expect(reload).toHaveBeenCalledOnce()
})

it('leaves to a page that does not open to say why', async () => {
  refusing('borrowed_profile')
  render(<ProfileRefusals />)
  await siteFetch('/_serverFn/data')
  expect(screen.queryByRole('alert')).toBeNull()
  await siteFetch('/_serverFn/data', { method: 'POST' })
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Só quem entra com a própria conta Google muda isto.',
  )
  expect(screen.queryByRole('button')).toBeNull()
})
