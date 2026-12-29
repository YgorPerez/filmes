// @vitest-environment happy-dom
// Over the real router: a loader that fails puts the page's error in the
// place of the form, and `invalidate` says nothing of it.
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  useRouteContext,
} from '@tanstack/react-router'
import { QueryClient } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { receiveFailures } from '@filmes/finder/failure-report'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { Route as Playback } from '#/routes/_owner/reproducao'
import type { onReadAgain } from './read-again'
import { PreferenceSelect, PreferencesForm } from './preferences-form'

const { submit } = vi.hoisted(() => ({
  submit: vi.fn<() => Promise<{ to: string }>>(),
}))
vi.mock('#/content/people-mutations', () => ({
  audioProfileSubmit: submit,
}))

afterEach(() => {
  cleanup()
  submit.mockReset()
})

const nameIn = (context: object) => (context as { name?: string }).name
function OwnerName() {
  return <p>{useRouteContext({ strict: false, select: nameIn })}</p>
}

const SAVED = 'Preferências salvas.'
const quality = () => screen.getByRole<HTMLSelectElement>('combobox').value

/** Reprodução, its read and the root's the test's, with her quality chosen. */
async function changeQuality() {
  const said: unknown[] = []
  const stop = receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (failure) => void said.push(failure),
  })
  const read = vi.fn<() => Promise<string>>().mockResolvedValue('1080')
  const owner = vi.fn<() => Promise<string>>().mockResolvedValue('Ana')
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    beforeLoad: async () => ({ name: await owner() }),
    component: () => (
      <>
        <OwnerName />
        <Link to="/">Sair</Link>
        <Link to="/reproducao">Voltar</Link>
        <Outlet />
      </>
    ),
  })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/reproducao',
    loader: read,
    // The route's own rule, typed for its place in the site's tree.
    shouldReload: Playback.options.shouldReload as typeof onReadAgain,
    component: () => (
      <PreferencesForm person="ana" label="Reprodução">
        {() => (
          <PreferenceSelect
            name="qualidade"
            label="Qualidade"
            options={[
              ['1080', '1080p'],
              ['720', '720p'],
            ]}
            defaultValue={page.useLoaderData()}
          />
        )}
      </PreferencesForm>
    ),
  })
  const router = createRouter({
    routeTree: root.addChildren([
      page,
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => 'Início',
      }),
    ]),
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: ['/reproducao'] }),
    defaultPreloadStaleTime: 60_000,
    defaultErrorComponent: () => 'Esta página não abriu',
  })
  render(<RouterProvider router={router as never} />)
  const select = await screen.findByLabelText('Qualidade')
  const choose = (value: string) =>
    fireEvent.change(select, { target: { value } })
  return { said, stop, read, owner, choose, router }
}

const REFUSED = new TypeError('Failed to fetch')
const settled = () => act(() => new Promise((done) => setTimeout(done, 50)))

it('says that a choice was not saved, and leaves why (#5057)', async ({
  onTestFinished,
}) => {
  submit.mockRejectedValueOnce(REFUSED)
  const { said, stop, choose } = await changeQuality()
  onTestFinished(stop)
  choose('720')
  await screen.findByText(/Não foi possível salvar/)
  expect(said).toContainEqual({ operation: 'action', error: REFUSED })
})

it.for(['read', 'owner'] as const)(
  'keeps the form and the confirmed choice when the page fails to be read again (#4814): %s',
  async (part, { onTestFinished }) => {
    submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
    const page = await changeQuality()
    onTestFinished(page.stop)
    page[part].mockRejectedValueOnce(REFUSED)
    page.choose('720')
    await screen.findByText(SAVED)
    await waitFor(() =>
      expect(page.said).toEqual([{ operation: 'page', error: REFUSED }]),
    )
    await settled()
    expect(screen.queryByText('Esta página não abriu')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(SAVED)
    expect(quality()).toBe('720')
    expect(screen.queryByRole('alert')).toBeNull()

    // What the page read before the save is not what she finds as she returns.
    page.read.mockResolvedValue('720')
    fireEvent.click(screen.getByRole('link', { name: 'Sair' }))
    await screen.findByText('Início')
    fireEvent.click(screen.getByRole('link', { name: 'Voltar' }))
    await screen.findByLabelText('Qualidade')
    expect(quality()).toBe('720')
  },
)

it('shows what the page reads again, with the form as she left it (#4814)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValue({ to: '/reproducao?feito=1' })
  const { stop, choose, read, owner, router, said } = await changeQuality()
  onTestFinished(stop)
  const form = screen.getByRole('form')
  const first = Promise.withResolvers<string>()
  read.mockReturnValueOnce(first.promise).mockResolvedValue('1080')
  owner.mockResolvedValue('Ana Lima')
  choose('720')
  await screen.findByText(SAVED)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  // A second save does not take the read from before it.
  choose('1080')
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
  await screen.findByText('Ana Lima')
  first.resolve('720')
  await settled()
  expect(router.state.matches.at(-1)?.loaderData).toBe('1080')
  expect(screen.getByRole('form')).toBe(form)
  expect(quality()).toBe('1080')
  expect(said).toEqual([])
})

it('leaves no old form behind when she goes before the page is read (#4814)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  const { stop, choose, read, said } = await changeQuality()
  onTestFinished(stop)
  read.mockReturnValueOnce(new Promise(() => {}))
  choose('720')
  await screen.findByText(SAVED)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('link', { name: 'Sair' }))
  await screen.findByText('Início')
  read.mockResolvedValue('720')
  fireEvent.click(screen.getByRole('link', { name: 'Voltar' }))
  await screen.findByLabelText('Qualidade')
  expect(quality()).toBe('720')
  expect(said).toEqual([])
})
