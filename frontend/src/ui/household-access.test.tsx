// @vitest-environment happy-dom
// Entrar na Casa (#3205) on the Casa's page and on the page its link opens:
// what a Dono can still end, and where the link's token is.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { HouseholdScreen } from './household'
import { HouseholdInvitePage } from './household-invite'
import type { HouseholdPage } from './household-view'
import { CONFIGURED_HOUSEHOLD } from './screens/household-samples.fixture'
import { onScreen } from './screens/screen.fixture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

async function show(path: string, page: ReactNode) {
  const { loaders, decorators } = onScreen(path, 'none')
  const loaded = await loaders[0]!()
  render(decorators[0]!(() => page, { loaded }))
}

/** The server's answers by action, and what was asked of it. */
function server(answers: Record<string, () => Response>) {
  const asked: { action: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const action = url.split('/').at(-1)!
    asked.push({ action, body: JSON.parse(init.body) })
    return answers[action]!()
  })
  return asked
}

const casa = (
  access: HouseholdPage['access'],
  more: Partial<HouseholdPage> = {},
) => ({ ...CONFIGURED_HOUSEHOLD, access, ...more })
const LINK_ONLY = {
  opened: true,
  status: { configuredOn: '18 dez 2025', linkUntil: '26 nov 2026' },
} as const

it('a link still working can be cancelled when the server can no longer read it', async () => {
  const asked = server({ cancelar: () => Response.json({}) })
  await show(
    '/casas/casa-do-bruno',
    <HouseholdScreen
      household={casa(LINK_ONLY)}
      self="bruno"
      technical="tecnicos"
    />,
  )
  await userEvent.click(
    await screen.findByRole('button', { name: 'Cancelar link' }),
  )

  expect(await screen.findByText(/^Link cancelado/)).toBeDefined()
  expect(asked).toEqual([
    {
      action: 'cancelar',
      body: { casa: CONFIGURED_HOUSEHOLD.household },
    },
  ])
  expect(screen.queryByRole('button', { name: 'Cancelar link' })).toBeNull()
})

it('taking a Dono out says that the password and the link go on, only when there are any', async () => {
  const members = CONFIGURED_HOUSEHOLD.members.map((member) => ({
    ...member,
    owner: true,
  }))
  const words = /A senha e o link da Casa continuam valendo/
  await show(
    '/casas/casa-do-bruno',
    <HouseholdScreen household={casa(LINK_ONLY, { members })} self="bruno" />,
  )
  // Each one's Tirar, and her own Sair da Casa.
  expect(await screen.findAllByText(words)).toHaveLength(members.length)
  cleanup()

  await show(
    '/casas/casa-do-bruno',
    <HouseholdScreen
      household={casa({ opened: true, status: null }, { members })}
      self="bruno"
    />,
  )
  await screen.findAllByText(members[0]!.name)
  expect(screen.queryByText(words)).toBeNull()
})

const invite = (leaves: boolean) => ({
  convite: () => Response.json({ name: 'Sala', signedIn: false, leaves }),
  aceitar: () => new Response(null, { status: 503 }),
})

it('the link’s page takes its token out of the address and still enters with it', async () => {
  const asked = server(invite(false))
  window.history.replaceState(null, '', '/entrar-na-casa#token-de-exemplo')
  await show('/entrar-na-casa', <HouseholdInvitePage />)
  const enter = await screen.findByRole('button', { name: 'Entrar na Casa' })
  expect(window.location.href).not.toContain('token-de-exemplo')
  expect(window.location.hash).toBe('')
  expect(screen.queryByText(/Você sai da Casa/)).toBeNull()

  await userEvent.click(enter)
  await screen.findByRole('button', { name: 'Tentar de novo' })
  expect(asked).toEqual(
    ['convite', 'aceitar'].map((action) => ({
      action,
      body: { chave: 'token-de-exemplo' },
    })),
  )
})

const joins = {
  ...invite(false),
  aceitar: () => Response.json({}),
}
const OFFER = 'Quer o Finder na sua TV?'

it('who joined by the link is offered Finder on the TV, and skipping leads to the profiles (#4027)', async () => {
  server(joins)
  const went = vi.spyOn(window.location, 'replace').mockReturnValue()
  window.history.replaceState(null, '', '/entrar-na-casa#token-de-exemplo')
  await show('/entrar-na-casa', <HouseholdInvitePage />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Entrar na Casa' }),
  )
  await screen.findByRole('heading', { name: OFFER })
  expect(
    screen
      .getByRole('link', { name: 'Como colocar o Finder na TV' })
      .getAttribute('href'),
  ).toBe('/na-tv')
  expect(went).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(went.mock.calls).toEqual([['/perfis']])
  cleanup()

  // Back from the guide, or the page again: the step came once.
  await show('/entrar-na-casa', <HouseholdInvitePage />)
  await waitFor(() => expect(went).toHaveBeenCalledTimes(2))
  expect(went).toHaveBeenLastCalledWith('/perfis')
  expect(screen.queryByRole('heading', { name: OFFER })).toBeNull()
  expect(screen.queryByText('Este link não abre a Casa')).toBeNull()
  went.mockRestore()
})

it('the link’s page says it will leave the Casa open in this browser', async () => {
  server(invite(true))
  window.history.replaceState(null, '', '/entrar-na-casa#token-de-exemplo')
  await show('/entrar-na-casa', <HouseholdInvitePage />)
  expect(
    await screen.findByText(/Você sai da Casa aberta neste navegador/),
  ).toBeDefined()
})

it('the link’s page says it is opening while the answer is slow, and offers to try again at the limit', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    window.history.replaceState(null, '', '/entrar-na-casa#token-de-exemplo')
    await show('/entrar-na-casa', <HouseholdInvitePage />)
    expect(screen.getByRole('status').textContent).toBe('Abrindo a página')
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain(
      'Não deu para abrir agora.',
    )
    screen.getByRole('button', { name: 'Tentar de novo' })
  } finally {
    vi.useRealTimers()
  }
})

it('an invite already on the screen stays when reading it again never answers', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    let reads = 0
    server({
      ...invite(false),
      convite: () =>
        ++reads === 1
          ? invite(false).convite()
          : (new Promise<Response>(() => {}) as never),
    })
    window.history.replaceState(null, '', '/entrar-na-casa#token-de-exemplo')
    await show('/entrar-na-casa', <HouseholdInvitePage />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(
      await screen.findByRole('button', { name: 'Entrar na Casa' }),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Tentar de novo' }),
    )
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(reads).toBe(2)
    expect(screen.queryByRole('alert')).toBeNull()
    screen.getByRole('button', { name: 'Entrar na Casa' })
  } finally {
    vi.useRealTimers()
  }
})
