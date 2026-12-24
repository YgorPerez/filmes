// @vitest-environment happy-dom
// A form posted by `fetch` (#235): it stays busy until the page it went to
// has its data again, runs what the screen asked for only then, and never
// sends a post twice: an answer it cannot go by is said in place. The
// server's side is faked at `fetch`, the page's data at the route's loader.
import {
  receiveFailures,
  type FailureReceiver,
} from '@filmes/finder/failure-report'
import { queueActionSubmit } from '#/content/import-actions'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { PostAnswers, ValidatedForm } from './post-form'
import { POST_FAILED } from './ds/notice'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A loader whose second and later runs wait for `finish`, or fail. */
function pageData(next: 'waits' | 'fails' = 'waits') {
  let finish = () => {}
  const loads = vi.fn<() => Promise<void> | void>(() => {
    if (loads.mock.calls.length === 1) return
    if (next === 'fails') return Promise.reject(new Error('down'))
    return new Promise<void>((resolve) => (finish = resolve))
  })
  return { loads, finish: () => finish() }
}

/** A `ValidatedForm` on `/fila` under a router, as the app has it. */
function showForm(
  loads: () => Promise<void> | void,
  onAnswer: ComponentProps<typeof PostAnswers>['onAnswer'] = () => false,
) {
  const router = createRouter({
    routeTree: createRootRoute({
      loader: loads,
      component: () => (
        <PostAnswers onAnswer={onAnswer}>
          <ValidatedForm
            submit={queueActionSubmit}
            action="/fila/acao"
            label="Descartar"
          >
            {(busy) => (
              <button type="submit" disabled={busy}>
                {busy ? 'Descartando…' : 'Descartar'}
              </button>
            )}
          </ValidatedForm>
        </PostAnswers>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/fila'] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

const answering = (answer: () => Promise<Response>) => {
  const answered = vi.fn<typeof fetch>(answer)
  vi.stubGlobal('fetch', answered)
  return answered
}

const send = async () =>
  userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'Descartar' }))

it('stays busy until the page has its data again, loaded once', async () => {
  answering(() => Promise.resolve(Response.json({ to: '/fila?feito=1' })))
  const { loads, finish } = pageData()
  const router = showForm(loads)

  await send()

  await waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
  // The notice of the address waits for the data it speaks of (#1041).
  expect(router.state.location.href).toBe('/fila')
  expect(
    (screen.getByRole('button', { name: 'Descartando…' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  finish()
  expect(
    (
      (await screen.findByRole('button', {
        name: 'Descartar',
      })) as HTMLButtonElement
    ).disabled,
  ).toBe(false)
  expect(router.state.location.href).toBe('/fila?feito=1')
  expect(loads).toHaveBeenCalledTimes(2)
})

it('runs what the screen asked for once the page loaded, not before', async () => {
  answering(() => Promise.resolve(Response.json({ to: '/fila?feito=1' })))
  const { loads, finish } = pageData()
  const landed = vi.fn<() => void>()
  showForm(loads, () => landed)

  await send()

  await waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
  expect(landed).not.toHaveBeenCalled()
  finish()
  await waitFor(() => expect(landed).toHaveBeenCalledOnce())
})

it('leaves what the screen asked for when the page fails to load', async () => {
  answering(() => Promise.resolve(Response.json({ to: '/fila?feito=1' })))
  const { loads } = pageData('fails')
  const landed = vi.fn<() => void>()
  const router = showForm(loads, () => landed)

  await send()

  await waitFor(() =>
    expect(router.state.matches.some((m) => m.status === 'error')).toBe(true),
  )
  expect(landed).not.toHaveBeenCalled()
})

it.each([
  [
    'answers another thing',
    () => Promise.resolve(new Response('Origem recusada', { status: 403 })),
  ],
  ['cannot be reached', () => Promise.reject(new TypeError('offline'))],
])('says so, and sends nothing again, when the route %s', async (_, answer) => {
  const answered = answering(answer)
  const plain = vi
    .spyOn(HTMLFormElement.prototype, 'submit')
    .mockImplementation(() => {})
  const router = showForm(pageData().loads)

  await send()

  expect((await screen.findByRole('alert')).textContent).toBe(POST_FAILED)
  expect(answered).toHaveBeenCalledOnce()
  expect(plain).not.toHaveBeenCalled()
  expect(router.state.location.href).toBe('/fila')
  // The next post clears it while it runs.
  answered.mockImplementation(() => new Promise<Response>(() => {}))
  await send()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('takes no browser bubble with a check, and posts nothing it refuses', async () => {
  const answered = answering(() =>
    Promise.resolve(Response.json({ to: '/fila?feito=1' })),
  )
  const check = vi.fn<(form: HTMLFormElement) => boolean>(() => false)
  render(
    <ValidatedForm
      submit={queueActionSubmit}
      action="/fila/acao"
      label="Descartar"
      check={check}
    >
      {() => <button type="submit">Descartar</button>}
    </ValidatedForm>,
  )

  await send()

  expect(
    screen.getByRole<HTMLFormElement>('form', { name: 'Descartar' }).noValidate,
  ).toBe(true)
  expect(check).toHaveBeenCalledOnce()
  expect(answered).not.toHaveBeenCalled()
})

it('says a field the browser would stop on in Portuguese, without the post', async () => {
  const answered = answering(() =>
    Promise.resolve(Response.json({ to: '/fila?feito=1' })),
  )
  render(
    <ValidatedForm
      submit={queueActionSubmit}
      action="/fila/acao"
      label="Descartar"
    >
      {() => (
        <>
          <label>
            Nome
            <input name="nome" required />
          </label>
          <button type="submit">Descartar</button>
        </>
      )}
    </ValidatedForm>,
  )

  await send()

  expect(
    screen.getByRole<HTMLFormElement>('form', { name: 'Descartar' }).noValidate,
  ).toBe(true)
  expect(screen.getByRole('alert').textContent).toBe(
    'Nome: Falta preencher este campo.',
  )
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
  expect(answered).not.toHaveBeenCalled()
  // Typing takes the message away.
  await userEvent.type(screen.getByRole('textbox'), 'Ana')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('lets the field say it under itself, with fieldMessages', async () => {
  answering(() => Promise.resolve(Response.json({ to: '/fila?feito=1' })))
  render(
    <ValidatedForm
      submit={queueActionSubmit}
      action="/fila/acao"
      label="Descartar"
      fieldMessages
    >
      {(_, said) => (
        <>
          <input name="nome" aria-label="Nome" required />
          <span data-testid="sob">{said('nome')}</span>
          <button type="submit">Descartar</button>
        </>
      )}
    </ValidatedForm>,
  )

  await send()

  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByTestId('sob').textContent).toBe(
    'Falta preencher este campo.',
  )
})

it('reports a refusal the page did not expect, and none of the expected ones', async () => {
  const send = vi.fn<FailureReceiver['send']>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  for (const status of [401, 409, 423, 429, 403]) {
    render(
      <ValidatedForm submit={async () => ({ status })} action="/fila/acao">
        {(busy) => (
          <button type="submit" disabled={busy}>
            Enviar
          </button>
        )}
      </ValidatedForm>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await screen.findByRole('alert')
    cleanup()
  }
  expect(send.mock.calls).toEqual([
    [{ operation: 'action', code: 'refused_403' }, []],
  ])
})
