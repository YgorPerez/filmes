// @vitest-environment happy-dom
// The app shell around every Dono page: the top bar with the avatar's
// menu, the five tabs in their two places, and the push strip for an admin.
import type { PushStatus } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { OutsideShell } from './outside-shell'
import { AppShell, PublicNotFound, PublicShell } from './shell'

afterEach(cleanup)

const ALERT: PushStatus = {
  enabled: true,
  pending: 4,
  failures: 5,
  failingSince: '2026-11-20T10:00:00Z',
  lastError: 'fatal',
  alert: true,
  lastPushedAt: null,
  queued: [],
}

const show = ({
  path = '/',
  admin = false,
  alert = null,
}: {
  path?: string
  admin?: boolean
  alert?: PushStatus | null
} = {}) =>
  render(
    <AppShell
      owner={{
        name: 'Bruno',
        person: 'bruno',
        admin,
        email: 'bruno@example.org',
      }}
      path={path}
      alert={alert}
    >
      <main>a página</main>
    </AppShell>,
  )

/** The menu the avatar's button opens (a popover, closed in the test). */
const menuOf = (button: HTMLElement) => {
  const menu = document.getElementById(button.getAttribute('popovertarget')!)
  if (!menu) throw new Error('no menu')
  return menu
}

/** Both places of the tabs: the top bar's (from 900px) and the bottom's. */
const tabBars = () => screen.getAllByRole('navigation', { name: 'Seções' })

describe('AppShell', () => {
  it('wraps the page with "filmes" leading home, and no alert', () => {
    const { container } = show()
    expect(screen.getByText('a página')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'filmes, início' })).toHaveProperty(
      'pathname',
      '/',
    )
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('has the five tabs in both places, each with its name', () => {
    show({ admin: true })
    const bars = tabBars()
    expect(bars).toHaveLength(2)
    for (const bar of bars)
      expect(
        within(bar)
          .getAllByRole('link')
          .map((a) => [a.textContent, a.getAttribute('href')]),
      ).toEqual([
        ['Início', '/'],
        ['Sessões', '/sessoes'],
        ['Galeria', '/galeria'],
        ['Pessoas', '/pessoas'],
        ['Meu gosto', '/meu-gosto'],
      ])
  })

  it('has the Catálogo search in the bar, a GET to /buscar', () => {
    show()
    const search = within(screen.getByRole('banner')).getByRole('search', {
      name: 'Buscar filmes e pessoas',
    })
    expect(search.getAttribute('action')).toBe('/buscar')
    expect(
      within(search).getByRole('combobox', { name: 'Buscar filmes e pessoas' }),
    ).toHaveProperty('name', 'q')
  })

  it('opens the menu from the avatar, with Sair by POST', () => {
    show()
    const avatar = screen.getByRole('button', { name: 'Sua conta: Bruno' })
    const menu = menuOf(avatar)
    expect(menu.getAttribute('popover')).toBe('auto')
    expect(menu.getAttribute('aria-label')).toBe('Conta')
    const logout = within(menu).getByRole('button', {
      name: 'Sair',
      hidden: true,
    })
    const form = logout.closest('form')
    expect(form?.getAttribute('method')).toBe('post')
    expect(form?.getAttribute('action')).toBe('/auth/logout')
    expect(
      within(menu).queryByRole('link', { name: /Operações/, hidden: true }),
    ).toBeNull()
  })
})

describe('AppShell, the tabs and the menu', () => {
  it('puts Operações in the menu for an admin, saying when the push fails', () => {
    show({ admin: true })
    // Closed until the avatar opens it: hidden from the tree till then.
    const menu = () => menuOf(screen.getByRole('button', { name: /Sua conta/ }))
    expect(
      within(menu()).getByRole('link', { name: 'Operações', hidden: true }),
    ).toHaveProperty('pathname', '/operacoes')
    cleanup()
    show({ admin: true, alert: ALERT })
    expect(
      within(menu()).getByRole('link', { name: /^Operações/, hidden: true })
        .textContent,
    ).toBe('Operaçõesenvio falhando')
  })

  it.each([
    ['/', 'Início'],
    ['/sessoes/2026-11-20-1', 'Sessões'],
    ['/sessoes/2026-11-20-1/contar', 'Sessões'],
    ['/galeria', 'Galeria'],
    ['/pessoas/vera', 'Pessoas'],
    ['/pessoas/vera/importar', 'Pessoas'],
    ['/casas', 'Pessoas'],
    ['/casas/casa-do-bruno', 'Pessoas'],
    ['/meu-gosto', 'Meu gosto'],
    ['/meu-gosto/fila', 'Meu gosto'],
    // The pages outside the tabs, in their section (#921).
    ['/feed', 'Início'],
    ['/diario', 'Meu gosto'],
    ['/listas/abc123', 'Meu gosto'],
    ['/pessoas/bruno/estatisticas', 'Meu gosto'],
    ['/pessoas/bruno/retrospectiva/2026', 'Meu gosto'],
    ['/pessoas/brunoca/estatisticas', 'Pessoas'],
  ])('marks the tab of %s', (path, tab) => {
    show({ path })
    for (const bar of tabBars())
      expect(
        within(bar)
          .getAllByRole('link')
          .filter((a) => a.getAttribute('aria-current') === 'page')
          .map((a) => a.textContent),
      ).toEqual([tab])
  })

  it.each(['/operacoes', '/lancamentos', '/creditos'])(
    'marks no tab and not the avatar on %s',
    (path) => {
      show({ path, admin: true })
      for (const bar of tabBars())
        expect(within(bar).queryByRole('link', { current: 'page' })).toBeNull()
      expect(
        screen
          .getByRole('button', { name: 'Sua conta: Bruno' })
          .getAttribute('aria-current'),
      ).toBeNull()
    },
  )

  it('puts the pages no tab leads to in the menu, marked on their page', () => {
    show({ path: '/lancamentos' })
    const menu = menuOf(screen.getByRole('button', { name: /Sua conta/ }))
    const links = within(menu).getAllByRole('link', { hidden: true })
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Feed', '/feed'],
      ['Diário', '/diario'],
      ['Listas', '/listas'],
      ['Estatísticas', '/pessoas/bruno/estatisticas'],
      ['Casas', '/casas'],
      ['Lançamentos', '/lancamentos'],
    ])
    expect(
      links
        .filter((a) => a.getAttribute('aria-current') === 'page')
        .map((a) => a.textContent),
    ).toEqual(['Lançamentos'])
  })

  it('hides the bottom tabs on a screen with its own action bar', () => {
    render(
      <AppShell
        owner={{
          name: 'Bruno',
          person: 'bruno',
          admin: false,
          email: 'bruno@example.org',
        }}
        path="/meu-gosto/notas"
        alert={null}
      >
        <div data-action-bar="">Pronto</div>
      </AppShell>,
    )
    const bottom = tabBars().find((bar) => bar.hasAttribute('data-tab-bar'))
    expect(bottom?.className).toContain(
      'group-has-[[data-action-bar]]/shell:hidden',
    )
  })

  it('says in the menu which Google e-mail entered', () => {
    show()
    const menu = menuOf(screen.getByRole('button', { name: /Sua conta/ }))
    expect(menu.textContent).toContain('Entrou com bruno@example.org')
  })
})

describe('AppShell, the alert and the footer', () => {
  it('shows an admin the strip of a push that keeps failing, with a link to Operações', () => {
    show({ admin: true, alert: ALERT })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(
      'falhou 5 vezes seguidas. 4 commits na fila.',
    )
    expect(
      within(alert).getByRole('link', { name: 'Ver Operações' }),
    ).toHaveProperty('pathname', '/operacoes')
  })

  it('leaves the strip out on Operações, whose push section says it first', () => {
    show({ admin: true, alert: ALERT, path: '/operacoes' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('links the credits from the footer, after the page', () => {
    show()
    const footer = screen.getByRole('contentinfo')
    expect(
      within(footer).getByRole('link', { name: 'Créditos das fontes' }),
    ).toHaveProperty('pathname', '/creditos')
    expect(
      screen.getByText('a página').compareDocumentPosition(footer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('marks the footer link as the current page on the credits, and no tab', () => {
    show({ path: '/creditos' })
    const credits = within(screen.getByRole('contentinfo')).getByRole('link', {
      name: 'Créditos das fontes',
    })
    expect(credits.getAttribute('aria-current')).toBe('page')
    expect(credits.className).not.toContain('underline-offset')
    expect(
      screen
        .getAllByRole('link')
        .filter((a) => a.getAttribute('aria-current') === 'page'),
    ).toEqual([credits])
  })

  it('leaves the footer link unmarked on any other page', () => {
    show()
    expect(
      within(screen.getByRole('contentinfo'))
        .getByRole('link', { name: 'Créditos das fontes' })
        .getAttribute('aria-current'),
    ).toBeNull()
  })

  it('keeps the bar, the tabs, the strip and the footer on one column on every page', () => {
    /** The max-width classes of a strip's inner column. */
    const column = (el: Element | null) =>
      (el?.firstElementChild?.className ?? '')
        .split(' ')
        .filter((c) => c.includes('max-w-'))
    const columns = new Set<string>()
    for (const path of ['/', '/sessoes', '/galeria', '/filme/tt0000001']) {
      show({ admin: true, alert: ALERT, path })
      const bar = column(screen.getByRole('banner'))
      expect(bar).toEqual(column(screen.getByRole('contentinfo')))
      expect(bar).toEqual(column(screen.getByRole('alert').parentElement))
      expect(bar).toEqual(column(tabBars()[0]!))
      columns.add(bar.join(' '))
      cleanup()
    }
    expect([...columns]).toEqual(['max-w-page min-[900px]:max-w-wide'])
  })
})

describe('OutsideShell', () => {
  it('has the bar with filmes alone, the page and the footer', () => {
    render(
      <OutsideShell>
        <main>a página</main>
      </OutsideShell>,
    )
    expect(
      screen
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['filmes', '/'],
      ['Créditos das fontes', '/creditos'],
    ])
    expect(
      screen
        .getByRole('link', { name: 'Créditos das fontes' })
        .getAttribute('aria-current'),
    ).toBeNull()
  })
})

describe('PublicShell and PublicNotFound', () => {
  const BRUNO = {
    name: 'Bruno',
    person: 'bruno',
    admin: false,
    email: 'bruno@example.org',
  }

  it('frames a public page with Entrar for a visitor, and in the app for a Dono', () => {
    render(
      <PublicShell owner={null}>
        <main>o perfil</main>
      </PublicShell>,
    )
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Seções' })).toBeNull()
    cleanup()
    render(
      <PublicShell owner={BRUNO}>
        <main>o perfil</main>
      </PublicShell>,
    )
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull()
    expect(screen.getAllByRole('navigation', { name: 'Seções' })).toHaveLength(
      2,
    )
  })

  it('says the page is not there, in either frame', () => {
    for (const owner of [null, BRUNO]) {
      render(<PublicNotFound owner={owner} />)
      expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
      cleanup()
    }
  })
})
