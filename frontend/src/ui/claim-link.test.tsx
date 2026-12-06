// @vitest-environment jsdom
// The Link de reivindicação's pages (#521).
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ClaimKeeper, ClaimLanding } from './claim-link'

afterEach(cleanup)

const KEY = `${'a'.repeat(43)}.${'b'.repeat(43)}`
const teo = (live: { expiresOn: string } | null, address: string | null) => ({
  name: 'Teo',
  state: { claimable: true, live },
  address,
})

describe('the keeper page', () => {
  it('without a link, offers to make one', () => {
    render(<ClaimKeeper slug="teo" page={teo(null, null)} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Entregar Teo',
    )
    expect(screen.getByText('Nenhum link ativo.')).toBeTruthy()
    expect(screen.getByRole('button').textContent).toBe('Criar link')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('shows the new address once, the day it ends, and the switch-off', () => {
    render(
      <ClaimKeeper
        slug="teo"
        page={teo({ expiresOn: '2026-11-27' }, 'https://x/reivindicar')}
        notice="criado"
      />,
    )
    expect(screen.getByRole('textbox')).toHaveProperty(
      'value',
      'https://x/reivindicar',
    )
    expect(screen.getByText(/vence em 27 nov 2026/)).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Criar outro link',
      'Desligar o link',
    ])
  })

  it('for a Pessoa with her own account, says there is nothing to hand over', () => {
    render(
      <ClaimKeeper
        slug="teo"
        page={{ ...teo(null, null), state: { claimable: false, live: null } }}
      />,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/já entra com a própria conta/)).toBeTruthy()
  })

  it('when the engine failed, says so', () => {
    render(<ClaimKeeper slug="teo" page={null} refusal="falha" />)
    expect(screen.getAllByRole('alert')).toHaveLength(2)
  })
})

describe('the page the link opens', () => {
  it('names the Pessoa and leads to the Google login with the key', () => {
    render(
      <ClaimLanding
        chave={KEY}
        link={{ status: 'valid', person: 'teo', name: 'Teo' }}
      />,
    )
    expect(screen.getByRole('heading').textContent).toBe('Você é Teo?')
    expect(
      screen.getByRole('link', { name: 'Entrar com Google' }),
    ).toHaveProperty(
      'href',
      expect.stringContaining(`/auth/google?reivindicar=${KEY}`),
    )
  })

  it('says why the login did not claim', () => {
    render(
      <ClaimLanding
        chave={KEY}
        link={{ status: 'valid', person: 'teo', name: 'Teo' }}
        refusal="email"
      />,
    )
    expect(screen.getByRole('alert').textContent).toMatch(/outra conta/)
  })

  it.each([
    ['expired', /venceu/],
    ['revoked', /desligado/],
    ['used', /já foi usado/],
    ['unknown', /não existe/],
  ] as const)('a link %s says so and leads to Entrar', (status, text) => {
    render(<ClaimLanding chave={KEY} link={{ status }} />)
    expect(screen.getByRole('heading').textContent).toBe(
      'Este link não vale mais',
    )
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy()
  })

  it('when the engine failed, says so', () => {
    render(<ClaimLanding chave={KEY} link={null} />)
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
