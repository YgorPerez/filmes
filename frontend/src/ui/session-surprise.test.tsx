// @vitest-environment happy-dom
// Surpreenda-me (#652, #935): the link that asks, the drawn film with
// "Hoje é este", "Outro" carrying every film drawn and "Deixa pra lá";
// before the JavaScript, in place on the page, and with it, in a sheet
// whose links change only the address.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { SURPRISE } from './session-tonight.copy'
import { SessionSurprise, type Surprise } from './session-surprise'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const PAGE = '/sessoes/2026-11-20-iara'
const CONFIRM = { action: `${PAGE}/hoje` }
const DRAWN: Surprise = {
  after: ['tt9000101'],
  draw: { film: 'tt9000403', title: 'A Volta do Mar', left: 3 },
}

/** The piece inside a router at the Session's page. */
function routed(surprise: Surprise | null, look = null as never) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <SessionSurprise
          page={PAGE}
          surprise={surprise}
          look={look}
          confirm={CONFIRM}
        />
      ),
    }),
    history: createMemoryHistory({ initialEntries: [PAGE] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

describe('before the JavaScript', () => {
  it('shows the drawn film in place, with its Motivo and each way on', () => {
    document.body.innerHTML = renderToString(
      <SessionSurprise
        page={PAGE}
        surprise={DRAWN}
        look={{ poster: null, reason: 'Porque Iara gosta de Rui Tavares' }}
        confirm={CONFIRM}
      />,
    )
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.body.textContent).toContain(
      'Porque Iara gosta de Rui Tavares',
    )
    const form = document.querySelector('form')!
    expect(form.getAttribute('action')).toBe(CONFIRM.action)
    const links = Object.fromEntries(
      [...document.querySelectorAll('a')].map((a) => [
        a.textContent,
        a.getAttribute('href'),
      ]),
    )
    expect(links).toEqual({
      [SURPRISE.other]: `${PAGE}?surpresa=tt9000101,tt9000403`,
      [SURPRISE.drop]: PAGE,
    })
  })

  it('offers no Outro for the last film, and a new draw once all came out', () => {
    document.body.innerHTML = renderToString(
      <SessionSurprise
        page={PAGE}
        surprise={{ ...DRAWN, draw: { ...DRAWN.draw!, left: 0 } }}
        confirm={CONFIRM}
      />,
    )
    expect(document.body.textContent).not.toContain(SURPRISE.other)
    document.body.innerHTML = renderToString(
      <SessionSurprise
        page={PAGE}
        surprise={{ after: ['tt9000101'], draw: null }}
        confirm={CONFIRM}
      />,
    )
    expect(document.body.textContent).toContain(SURPRISE.done)
    expect(document.querySelector('form')).toBeNull()
    expect(
      document.querySelector(`a[href="${PAGE}?surpresa=sim"]`)?.textContent,
    ).toBe(SURPRISE.again)
  })
})

describe('with the JavaScript', () => {
  it('asks for a draw without reloading the page', async () => {
    const router = routed(null)
    fireEvent.click(await screen.findByRole('link', { name: SURPRISE.ask }))
    await waitFor(() =>
      expect(router.state.location.href).toBe(`${PAGE}?surpresa=sim`),
    )
  })

  it('opens the draw in a sheet, and Outro draws again in place', async () => {
    const router = routed(DRAWN)
    const sheet = await screen.findByRole('dialog', { name: SURPRISE.heading })
    expect((sheet as HTMLDialogElement).open).toBe(true)
    expect(
      new FormData(
        screen.getByRole<HTMLFormElement>('form', { name: SURPRISE.heading }),
      ).get('filme'),
    ).toBe('tt9000403')
    // Outro beside Hoje é este, and the X the one way out (#1457).
    expect(
      screen.getByRole('link', { name: SURPRISE.other }).closest('form'),
    ).toBe(screen.getByRole('form', { name: SURPRISE.heading }))
    expect(screen.queryByRole('link', { name: SURPRISE.drop })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: SURPRISE.other }))
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        surpresa: 'tt9000101,tt9000403',
      }),
    )
  })

  it('closing the sheet is Deixa pra lá', async () => {
    const router = routed(DRAWN)
    const sheet = await screen.findByRole('dialog', { name: SURPRISE.heading })
    await router.navigate({ href: `${PAGE}?surpresa=sim` })
    // Esc (#1342: the design system's sheet closes on its `cancel`).
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(router.state.location.href).toBe(PAGE))
  })
})
