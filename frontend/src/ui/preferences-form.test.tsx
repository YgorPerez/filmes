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
import { Route as Profile } from '#/routes/_owner/voce_.perfil'
import { SAVE_WAIT_MS } from './preference-saves'
import { PreferenceSelect, PreferencesForm } from './preferences-form'

type Owner = { name: string; person: string } | null
type OwnerCheck = () => Promise<{ owner: Owner }>
const { submit, read, owner } = vi.hoisted(() => ({
  submit: vi.fn<(to: string, fields: FormData) => Promise<{ to: string }>>(),
  read: vi.fn<(person?: string) => Promise<string | null>>(),
  owner: vi.fn<() => Promise<Owner>>(),
}))
vi.mock('#/content/people-mutations', () => ({
  audioProfileSubmit: submit,
}))
vi.mock('#/content/people', () => ({
  readAudioProfile: async ({ data }: { data?: string }) => {
    const quality = await read(data)
    const profile = {
      maxResolution: Number(quality),
      autoplay: false,
      theme: 'dark',
    }
    return quality === null ? null : { person: data ?? 'ana', profile }
  },
}))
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
/** Saves without an answer, which each test gives as it ends: the page keeps
 * them for as long as the document. */
const held: (() => void)[] = []
function holdSave() {
  const saving = Promise.withResolvers<{ to: string }>()
  submit.mockReturnValueOnce(saving.promise)
  const answer = () => saving.resolve({ to: '/reproducao?feito=1' })
  held.push(answer)
  return answer
}

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  for (const answer of held.splice(0)) answer()
  await settled()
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

type Kept = {
  person: string
  profile: { maxResolution: number; autoplay: boolean; theme: string }
} | null
type ProfileRead = { profile: Kept }
const UNREAD = 'Não deu para ler suas preferências agora.'
/** The page of a form, or what it says when her preferences were not read. */
function Page({
  label,
  kept,
  saves,
}: {
  label: string
  kept: Kept
  saves?: 'theme'
}) {
  if (!kept) return UNREAD
  const { person, profile } = kept
  return (
    <PreferencesForm key={person} person={person} label={label} saves={saves}>
      {() => (
        <>
          <PreferenceSelect
            name="qualidade"
            label="Qualidade"
            options={[
              ['2160', '4K'],
              ['1080', '1080p'],
              ['720', '720p'],
              ['0', 'Auto'],
            ]}
            defaultValue={String(profile.maxResolution)}
          />
          <input
            type="checkbox"
            name="reproducao-automatica"
            value="sim"
            defaultChecked={profile.autoplay}
          />
        </>
      )}
    </PreferencesForm>
  )
}

/** Reprodução, or Editar perfil, under the site's own root and gate: who is
 * logged in, the page's read and the save are the test's. */
async function openPlayback(path = '/reproducao') {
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
        <Link to="/reproducao" search={{ pessoa: 'bia' }}>
          De Bia
        </Link>
        <Link to="/reproducao" search={{ pessoa: 'ana' }}>
          De Ana
        </Link>
        <Link to="/voce/perfil">Editar perfil</Link>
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
    validateSearch: (search: { pessoa?: string }) => search,
    loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
    loader: Playback.options.loader as unknown as () => Promise<Kept>,
    shouldReload: Playback.options.shouldReload as unknown as () => boolean,
    component: () => {
      // As the page does for `?pessoa=`: the title names whose it is.
      const { pessoa } = page.useSearch()
      return (
        <Page
          label={pessoa ? `Reprodução de ${pessoa}` : 'Reprodução'}
          kept={page.useLoaderData()}
        />
      )
    },
  })
  const profile = createRoute({
    getParentRoute: () => gate,
    path: '/voce/perfil',
    validateSearch: (search: { pessoa?: string }) => search,
    loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
    loader: Profile.options.loader as unknown as () => Promise<ProfileRead>,
    shouldReload: Profile.options.shouldReload as unknown as () => boolean,
    component: () => (
      <Page
        label="Aparência"
        saves="theme"
        kept={(profile.useLoaderData() as ProfileRead).profile}
      />
    ),
  })
  const router = createRouter({
    routeTree: root.addChildren([
      gate.addChildren([page, profile]),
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
    history: createMemoryHistory({ initialEntries: [path] }),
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
  expect(router.state.matches.at(-1)?.loaderData).toMatchObject({
    profile: { maxResolution: 1080 },
  })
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
  // The page she is going to is asked for once.
  expect(away).toHaveBeenCalledOnce()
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

/** Reprodução with a save that has no answer yet, and she on Início. */
async function leaveUnanswered() {
  const page = await openPlayback()
  const answer = holdSave()
  page.choose('720')
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  press('Sair')
  await screen.findByText('Início')
  return { ...page, answer }
}

it('a save with no answer holds its page for a while, says so once and lets it open (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, said, answer } = await leaveUnanswered()
  onTestFinished(stop)
  vi.useFakeTimers()
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  press('Voltar')
  await pass(SAVE_WAIT_MS - 100)
  expect(read).toHaveBeenCalledOnce()
  await pass(300)
  // With what she chose, which the server does not have yet.
  expect(quality()).toBe('720')
  expect(screen.getByRole('status').textContent).toBe('Salvando…')
  expect(said).toEqual([{ operation: 'action', code: 'network_timeout' }])

  // Nor does the next visit wait for it.
  press('Sair')
  await pass(100)
  press('Voltar')
  await pass(100)
  expect(quality()).toBe('720')
  expect(said).toHaveLength(1)

  // Answered after all, the form there says so.
  read.mockResolvedValue('720')
  answer()
  await pass(100)
  expect(quality()).toBe('720')
  expect(screen.getByRole('status').textContent).toBe(SAVED)
})

it('a late answer leaves alone a choice she made since (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, answer } = await leaveUnanswered()
  onTestFinished(stop)
  vi.useFakeTimers()
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  press('Voltar')
  await pass(SAVE_WAIT_MS + 200)
  const form = screen.getByRole('form')
  holdSave()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '0' } })
  read.mockResolvedValue('720')
  answer()
  await pass(200)
  expect(screen.getByRole('form')).toBe(form)
  expect(quality()).toBe('0')
})

it.for([
  ['De Bia', 'bia', 'Reprodução de bia'],
  ['Editar perfil', undefined, 'Aparência'],
] as const)(
  'a save with no answer does not hold another page (#4814): %s',
  async ([link, whose, shown], { onTestFinished }) => {
    const { stop, said } = await leaveUnanswered()
    onTestFinished(stop)
    const before = read.mock.calls.length
    press(link)
    await settled()
    expect(read).toHaveBeenCalledTimes(before + 1)
    expect(read).toHaveBeenLastCalledWith(whose)
    expect(screen.getByRole('form', { name: shown })).toBeTruthy()
    expect(said).toEqual([])
  },
)

it('a save answered after she left reads neither page (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, away, answer, router, said } = await leaveUnanswered()
  onTestFinished(stop)
  await settled()
  const load = vi.spyOn(router, 'load')
  const preload = vi.spyOn(router, 'preloadRoute')
  const { length } = read.mock.calls
  answer()
  await settled()
  expect(away).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledTimes(length)
  expect(load).not.toHaveBeenCalled()
  expect(preload).not.toHaveBeenCalled()
  expect(said).toEqual([])
  read.mockResolvedValue('720')
  press('Voltar')
  await screen.findByLabelText('Qualidade')
  expect(quality()).toBe('720')
})

const autoplay = () => screen.getByRole<HTMLInputElement>('checkbox')
const sent = () =>
  submit.mock.calls.map(([, fields]) => [
    fields.get('qualidade'),
    fields.get('reproducao-automatica'),
  ])
const sentQualities = () =>
  submit.mock.calls.map(([, fields]) => fields.get('qualidade'))

it('a choice queued before she left never goes after a newer one (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, choose } = await openPlayback()
  onTestFinished(stop)
  const answer = holdSave()
  submit.mockResolvedValue({ to: '/reproducao?feito=1' })
  choose('720')
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  choose('0')
  press('Sair')
  await screen.findByText('Início')
  vi.useFakeTimers()
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  press('Voltar')
  await pass(SAVE_WAIT_MS + 200)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2160' } })
  await pass(200)
  // Sent now, it could reach the server before the one on its way.
  expect(sentQualities()).toEqual(['720'])
  expect(screen.getByRole('status').textContent).toBe('Salvando…')
  read.mockResolvedValue('2160')
  answer()
  await pass(200)
  expect(sentQualities()).toEqual(['720', '2160'])
  expect(screen.getByRole('status').textContent).toBe(SAVED)
  expect(quality()).toBe('2160')
})

it('corrects a page that was still reading as the late answer came (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, away, answer } = await leaveUnanswered()
  onTestFinished(stop)
  vi.useFakeTimers()
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const old = Promise.withResolvers<string>()
  read.mockReturnValueOnce(old.promise).mockResolvedValue('720')
  press('Voltar')
  await pass(SAVE_WAIT_MS + 200)
  expect(read).toHaveBeenCalledTimes(2)
  answer()
  await pass(200)
  old.resolve('1080')
  await pass(200)
  expect(quality()).toBe('720')
  expect(away).toHaveBeenCalledOnce()
})

it('reads once the page that waited for the answer (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, answer } = await leaveUnanswered()
  onTestFinished(stop)
  press('Voltar')
  await settled()
  read.mockClear().mockResolvedValue('720')
  answer()
  await screen.findByLabelText('Qualidade')
  await settled()
  expect(quality()).toBe('720')
  expect(read).toHaveBeenCalledOnce()
})

it.for([
  ['/reproducao', 'Reprodução'],
  ['/voce/perfil', 'Aparência'],
] as const)(
  'keeps the confirmed form when the engine did not give her preferences (#4814): %s',
  async ([path, label], { onTestFinished }) => {
    submit.mockResolvedValueOnce({ to: `${path}?feito=1` })
    const { stop, choose, said } = await openPlayback(path)
    onTestFinished(stop)
    read.mockResolvedValue(null)
    choose('720')
    await screen.findByText(SAVED)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await settled()
    expect(screen.queryByText(UNREAD)).toBeNull()
    expect(screen.getByRole('form', { name: label })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(SAVED)
    expect(quality()).toBe('720')
    expect(said).toEqual([
      { operation: 'page', error: new Error('Preferences not read') },
    ])
  },
)

it('a profile another tab opened is no failed read (#3677)', async ({
  onTestFinished,
}) => {
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  const { stop, choose, said } = await openPlayback()
  onTestFinished(stop)
  const reload = documentReloads()
  owner.mockResolvedValue({ name: 'Bia', person: 'bia' })
  read.mockResolvedValue(null)
  choose('720')
  await waitFor(() => expect(reload).toHaveBeenCalledWith('/reproducao'))
  expect(said).toEqual([])
})

it.for(['Voltar', 'De Ana'])(
  'a choice made on her return takes the ones still on their way with it (#4814): %s',
  async (back, { onTestFinished }) => {
    const { stop, choose } = await openPlayback()
    onTestFinished(stop)
    const answer = holdSave()
    submit.mockResolvedValue({ to: '/reproducao?feito=1' })
    choose('720')
    await waitFor(() => expect(submit).toHaveBeenCalledOnce())
    // Two behind it, one control each: the last of each is hers.
    choose('0')
    choose('2160')
    press('Sair')
    await screen.findByText('Início')
    vi.useFakeTimers()
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    press(back)
    await pass(SAVE_WAIT_MS - 100)
    expect(read).toHaveBeenCalledOnce()
    await pass(300)
    expect(quality()).toBe('2160')
    fireEvent.click(autoplay())
    await pass(100)
    expect(sent()).toEqual([['720', null]])
    answer()
    await pass(200)
    expect(sent()).toEqual([
      ['720', null],
      ['2160', 'sim'],
    ])

    // The server's answer, still from before: nothing goes back.
    fireEvent.click(autoplay())
    await pass(200)
    expect(sent().at(-1)).toEqual(['2160', null])
    expect(screen.getByRole('status').textContent).toBe(SAVED)
  },
)

it('the same page by the other address keeps one order of saves (#4814)', async ({
  onTestFinished,
}) => {
  const { stop } = await openPlayback('/reproducao?pessoa=ana')
  onTestFinished(stop)
  const answer = holdSave()
  submit.mockResolvedValue({ to: '/reproducao?feito=1' })
  fireEvent.click(autoplay())
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  press('Sair')
  await screen.findByText('Início')
  vi.useFakeTimers()
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  press('Voltar')
  await pass(SAVE_WAIT_MS + 200)
  expect(autoplay().checked).toBe(true)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '720' } })
  await pass(100)
  expect(sent()).toEqual([['1080', 'sim']])
  answer()
  await pass(200)
  expect(sent()).toEqual([
    ['1080', 'sim'],
    ['720', 'sim'],
  ])
})

it('a save that failed while she was away is there with the way to try again (#4814)', async ({
  onTestFinished,
}) => {
  const { stop, choose, said } = await openPlayback()
  onTestFinished(stop)
  const saving = Promise.withResolvers<{ to: string }>()
  submit
    .mockReturnValueOnce(saving.promise)
    .mockResolvedValue({ to: '/reproducao?feito=1' })
  choose('720')
  await waitFor(() => expect(submit).toHaveBeenCalledOnce())
  press('Sair')
  await screen.findByText('Início')
  saving.reject(REFUSED)
  await settled()
  press('Voltar')
  await screen.findByText(/Não foi possível salvar/)
  expect(quality()).toBe('720')
  expect(said).toEqual([{ operation: 'action', error: REFUSED }])
  // Her next choice does not lose it either.
  fireEvent.click(autoplay())
  await screen.findByText(SAVED)
  expect(sent().at(-1)).toEqual(['720', 'sim'])
})

it("a save on its way changes no other person's page (#4814)", async ({
  onTestFinished,
}) => {
  const { stop } = await leaveUnanswered()
  onTestFinished(stop)
  press('De Bia')
  await screen.findByRole('form', { name: 'Reprodução de bia' })
  expect(quality()).toBe('1080')
  expect(screen.queryByRole('status')).toBeNull()
  submit.mockResolvedValueOnce({ to: '/reproducao?feito=1' })
  fireEvent.click(autoplay())
  await screen.findByText(SAVED)
  expect(submit.mock.lastCall?.[1].get('pessoa')).toBe('bia')
  expect(sent().at(-1)).toEqual(['1080', 'sim'])
})

it('what one form has on its way takes nothing from the others (#4814)', async ({
  onTestFinished,
}) => {
  const { router, stop } = await leaveUnanswered()
  onTestFinished(stop)
  press('Editar perfil')
  await screen.findByRole('form', { name: 'Aparência' })
  expect(screen.queryByRole('status')).toBeNull()
  expect(router.state.matches.at(-1)?.loaderData).toMatchObject({
    profile: { profile: { theme: 'dark', maxResolution: 720 } },
  })
})
