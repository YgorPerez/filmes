// @vitest-environment happy-dom
// The app shell around every Dono page (#987): the four tabs, no other
// menu, the push strip for an admin and the footer.
import type { PushStatus } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { OutsideShell } from './outside-shell'
import { AppShell, OpenShell, PublicNotFound, PublicShell } from './shell'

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

const BRUNO = {
  name: 'Bruno',
  person: 'bruno',
  admin: false,
  email: 'bruno@example.org',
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
    <AppShell owner={{ ...BRUNO, admin }} path={path} alert={alert}>
      <main>a página</main>
    </AppShell>,
  )

const tabBar = () => screen.getByRole('navigation', { name: 'Principal' })

const current = () =>
  within(tabBar())
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'page')
    .map((a) => a.textContent)

describe('AppShell', () => {
  it('wraps the page with the four tabs, one bar, and no alert', () => {
    const { container } = show()
    expect(screen.getByText('a página')).toBeTruthy()
    expect(
      within(tabBar())
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Hoje', '/'],
      ['Explorar', '/explorar'],
      ['Amigos', '/amigos'],
      ['Você', '/voce'],
    ])
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('opens with the skip link, which lands on the page (#1060)', () => {
    const { container } = show()
    const links = container.querySelectorAll('a[href]')
    expect(links[0]?.textContent).toBe('Pular para o conteúdo')
    expect(links[0]?.getAttribute('href')).toBe('#conteudo')
    const target = container.querySelector('#conteudo')
    expect(target?.getAttribute('tabindex')).toBe('-1')
    expect(target?.textContent).toBe('a página')
  })

  it('has no hidden menu: no popover and no account button', () => {
    const { container } = show({ admin: true })
    expect(container.querySelector('[popover]')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['/', 'Hoje'],
    ['/sessoes/2026-11-20-1', 'Hoje'],
    ['/galeria', 'Explorar'],
    ['/filme/tt0000001', 'Explorar'],
    ['/feed', 'Amigos'],
    ['/pessoas/iara', 'Amigos'],
    ['/meu-gosto/notas', 'Você'],
    ['/pessoas/bruno/estatisticas', 'Você'],
    ['/operacoes', 'Você'],
  ])('marks the tab of %s', (path, tab) => {
    show({ path })
    expect(current()).toEqual([tab])
  })

  it('marks no tab on the 404', () => {
    show({ path: '' })
    expect(current()).toEqual([])
  })

  it('hides the bottom tabs on a phone screen with its own action bar', () => {
    const { container } = render(
      <AppShell owner={BRUNO} path="/meu-gosto/notas" alert={null}>
        <div data-action-bar="">Pronto</div>
      </AppShell>,
    )
    expect(container.querySelector('[data-tab-bar]')?.className).toContain(
      'max-[899px]:group-has-[[data-action-bar]]/shell:hidden',
    )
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

  it('marks the footer link as the current page on the credits, under Você', () => {
    show({ path: '/creditos' })
    const credits = within(screen.getByRole('contentinfo')).getByRole('link', {
      name: 'Créditos das fontes',
    })
    expect(credits.getAttribute('aria-current')).toBe('page')
    expect(current()).toEqual(['Você'])
  })

  it('leaves the footer link unmarked on any other page', () => {
    show()
    expect(
      within(screen.getByRole('contentinfo'))
        .getByRole('link', { name: 'Créditos das fontes' })
        .getAttribute('aria-current'),
    ).toBeNull()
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
      ['Pular para o conteúdo', '#conteudo'],
      ['filmes', '/'],
      ['Créditos das fontes', '/creditos'],
    ])
  })
})

describe('OpenShell (#1175)', () => {
  it('sends a visitor’s Entrar back to the page, and frames a Dono in the app with the strip', () => {
    const back = '/entrar?voltar=%2Ffilme%2Ftt1'
    render(
      <OpenShell owner={null} path="/filme/tt1" signIn={back}>
        <main>o filme</main>
      </OpenShell>,
    )
    expect(
      screen.getByRole('link', { name: 'Entrar' }).getAttribute('href'),
    ).toBe(back)
    expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull()
    cleanup()
    render(
      <OpenShell owner={BRUNO} path="/filme/tt1" alert={ALERT} signIn={back}>
        <main>o filme</main>
      </OpenShell>,
    )
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull()
    expect(current()).toEqual(['Explorar'])
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})

describe('PublicShell and PublicNotFound', () => {
  it('frames a public page with Entrar for a visitor, and in the app for a Dono', () => {
    render(
      <PublicShell owner={null} handle="iara">
        <main>o perfil</main>
      </PublicShell>,
    )
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull()
    cleanup()
    render(
      <PublicShell owner={BRUNO} handle="iara">
        <main>o perfil</main>
      </PublicShell>,
    )
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull()
    expect(current()).toEqual(['Amigos'])
  })

  it('puts her own Perfil under Você', () => {
    render(
      <PublicShell owner={BRUNO} handle="bruno">
        <main>o perfil</main>
      </PublicShell>,
    )
    expect(current()).toEqual(['Você'])
  })

  it('says the page is not there, in either frame', () => {
    for (const owner of [null, BRUNO]) {
      render(<PublicNotFound owner={owner} />)
      expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
      cleanup()
    }
  })
})
