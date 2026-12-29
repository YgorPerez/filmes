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
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { Route as Root } from '#/routes/__root'
import { Route as Gate } from '#/routes/_owner'
import { Route as Playback } from '#/routes/_owner/reproducao'
import { PreferenceSelect, PreferencesForm } from './preferences-form'

type Owner = { name: string; person: string } | null
type OwnerCheck = () => Promise<{ owner: Owner }>
const { submit, read, owner } = vi.hoisted(() => ({
  submit: vi.fn<() => Promise<{ to: string }>>(),
  read: vi.fn<() => Promise<string>>(),
  owner: vi.fn<() => Promise<Owner>>(),
}))
vi.mock('#/content/people-mutations', () => ({
  audioProfileSubmit: submit,
}))
vi.mock('#/content/people', () => ({ readAudioProfile: () => read() }))
vi.mock('#/content/owner', async (original) => ({
  ...(await original<object>()),
  ownerQuery: { queryKey: ['owner'], queryFn: () => owner() },
}))

beforeEach(() => {
  submit.mockReset()
  read.mockReset().mockResolvedValue('1080')
  owner.mockReset().mockResolvedValue({ name: 'Ana', person: 'ana' })
  document.documentElement.dataset.profile = 'ana'
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.profile
  vi.restoreAllMocks()
})

const nameIn = (context: object) =>
  (context as { owner?: Owner }).owner?.name ?? 'Ninguém'
function OwnerName() {
  return <p>{useRouteContext({ strict: false, select: nameIn })}</p>
}

const SAVED = 'Preferências salvas.'
const quality = () => screen.getByRole<HTMLSelectElement>('combobox').value
const press = (name: string) =>
  fireEvent.click(screen.getByRole('link', { name }))

/** Reprodução under the site's own root and gate: who is logged in, the page's
 * read and the save are the test's. */
async function openPlayback() {
  const said: unknown[] = []
  const stop = receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (failure) => void said.push(failure),
  })
  const away = vi.fn<() => Promise<null>>().mockResolvedValue(null)
  // The options are the routes' own, typed for their place in the site's tree.
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    beforeLoad: Root.options.beforeLoad as unknown as OwnerCheck,
    component: () => (
      <>
        <OwnerName />
        <Link to="/">Sair</Link>
        <Link to="/reproducao">Voltar</Link>
        <Outlet />
      </>
    ),
  })
  const gate = createRoute({
    getParentRoute: () => root,
    id: '_owner',
    beforeLoad: Gate.options.beforeLoad as unknown as OwnerCheck,
  })
  const page = createRoute({
    getParentRoute: () => gate,
    path: '/reproducao',
    loader: Playback.options.loader as unknown as typeof read,
    shouldReload: Playback.options.shouldReload as unknown as () => boolean,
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
      gate.addChildren([page]),
      createRoute({
        getParentRoute: () => root,
        path: '/',
        loader: away,
        component: () => 'Início',
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/entrar',
        component: () => 'Entre na sua conta',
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
  return { said, stop, read, owner, away, choose, router }
}

const documentReloads = () =>
  vi.spyOn(window.location, 'replace').mockImplementation(() => {})
const REFUSED = new TypeError('Failed to fetch')
const settled = () => act(() => new Promise((done) => setTimeout(done, 50)))

it('says that a choice was not saved, and leaves why (#5057)', async ({
  onTestFinished,
}) => {
  submit.mockRejectedValueOnce(REFUSED)
  const { said, stop, choose } = await openPlayback()
  onTestFinished(stop)
  choose('720')
  await screen.findByText(/Não foi possível salvar/)
  expect(said).toContainEqual({ operation: 'action', error: REFUSED })
})

it.for(['read', 'owner'] as const)(
  'keeps the form and the confirmed choice when the page fails to be read again (#4814): %s',
  async (part, { onTestFinished }) => {
    submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
    const page = await openPlayback()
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
    press('Sair')
    await screen.findByText('Início')
    press('Voltar')
    await screen.findByLabelText('Qualidade')
    expect(quality()).toBe('720')
  },
)

it('shows what the page reads again, with the form as she left it (#4814)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValue({ to: '/reproducao?feito=1' })
  const { stop, choose, router, said } = await openPlayback()
  onTestFinished(stop)
  const form = screen.getByRole('form')
  const first = Promise.withResolvers<string>()
  read.mockReturnValueOnce(first.promise).mockResolvedValue('1080')
  owner.mockResolvedValue({ name: 'Ana Lima', person: 'ana' })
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
  const { stop, choose, said } = await openPlayback()
  onTestFinished(stop)
  read.mockReturnValueOnce(new Promise(() => {}))
  choose('720')
  await screen.findByText(SAVED)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  press('Sair')
  await screen.findByText('Início')
  read.mockResolvedValue('720')
  press('Voltar')
  await screen.findByLabelText('Qualidade')
  expect(quality()).toBe('720')
  expect(said).toEqual([])
})

it('leaves no old form behind when the save is answered while she goes (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, choose, away, said } = await openPlayback()
  onTestFinished(stop)
  const saving = Promise.withResolvers<{ to: string }>()
  const leaving = Promise.withResolvers<null>()
  submit.mockReturnValueOnce(saving.promise)
  away.mockReturnValueOnce(leaving.promise)
  choose('720')
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  press('Sair')
  await waitFor(() => expect(away).toHaveBeenCalledOnce())
  read.mockResolvedValue('720')
  saving.resolve({ to: '/reproducao?feito=1' })
  await screen.findByText(SAVED)
  await settled()
  leaving.resolve(null)
  await screen.findByText('Início')
  await settled()
  press('Voltar')
  await screen.findByLabelText('Qualidade')
  await settled()
  expect(quality()).toBe('720')
  expect(said).toEqual([])
})

it('waits for the save when she is back before its answer (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, choose } = await openPlayback()
  onTestFinished(stop)
  const saving = Promise.withResolvers<{ to: string }>()
  submit.mockReturnValueOnce(saving.promise)
  choose('720')
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  press('Sair')
  await screen.findByText('Início')
  press('Voltar')
  await settled()
  read.mockResolvedValue('720')
  saving.resolve({ to: '/reproducao?feito=1' })
  await screen.findByLabelText('Qualidade')
  await settled()
  expect(quality()).toBe('720')
})

it('keeps the confirmed form when the login ended, and asks for it on the next page (#4814)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  const { stop, choose, router, said } = await openPlayback()
  onTestFinished(stop)
  const load = vi.spyOn(router, 'load')
  owner.mockResolvedValue(null)
  choose('720')
  await screen.findByText(SAVED)
  await waitFor(() => expect(owner).toHaveBeenCalledTimes(2))
  await settled()
  expect(load).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe('/reproducao')
  expect(screen.getByText('Ana')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(SAVED)
  expect(quality()).toBe('720')
  expect(said).toEqual([])
  // The root starts the next page from nothing, and the server asks there.
  const reload = documentReloads()
  press('Sair')
  await waitFor(() => expect(reload).toHaveBeenCalledWith('/'))
})

it('shows nothing of a profile another tab opened: the root starts a new page (#3677)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  const { stop, choose, router } = await openPlayback()
  onTestFinished(stop)
  const reload = documentReloads()
  owner.mockResolvedValue({ name: 'Bia', person: 'bia' })
  read.mockResolvedValue('de Bia')
  choose('720')
  await screen.findByText(SAVED)
  await waitFor(() => expect(reload).toHaveBeenCalledWith('/reproducao'))
  await settled()
  expect(screen.queryByText('Bia')).toBeNull()
  expect(quality()).toBe('720')
  expect(router._cache.size).toBe(0)
})
