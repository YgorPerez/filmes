import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vite-plus/test'
import { LOGIN_REFUSALS } from '#/content/login-back'
import { LOGIN } from './account-labels'
import { Login, TraktScreen } from './login'

describe('Login', () => {
  it('leads to the Google login with no refusal shown', () => {
    const html = renderToStaticMarkup(<Login />)
    expect(html).toMatch(/<a href="\/auth\/google"[^>]*>Entrar com Google<\/a>/)
    expect(html).not.toContain('role="alert"')
  })

  it.each(LOGIN_REFUSALS)('says why it refused: %s', (refusal) => {
    const html = renderToStaticMarkup(<Login refusal={refusal} />)
    expect(html).toContain('role="alert"')
    expect(html).toContain(LOGIN.refusals[refusal])
  })

  it('makes the retry the primary button when sign-in is unavailable', () => {
    const html = renderToStaticMarkup(<Login refusal="indisponivel" />)
    expect(html).not.toContain(LOGIN.google)
    const retry = new RegExp(
      `<a href="/auth/google" class="([^"]*)">${LOGIN.retry}</a>`,
      'u',
    ).exec(html)
    expect(retry?.[1]).toContain('bg-brand')
    expect(retry?.[1]).not.toContain('border-line')
  })

  it('says what the site is for and who gets in, before a trip to Google', () => {
    const html = renderToStaticMarkup(<Login />)
    expect(html).toContain(LOGIN.intro.lead)
    // No overline sentence over the heading (#1239).
    expect(html).not.toContain('text-overline')
    expect(html).toMatch(/<h1 id="entrar"[^>]*>Entrar<\/h1>/u)
    expect(html).toContain(LOGIN.access)
    // The lead says what she gets there, not the button again.
    expect(html).toContain('Sua lista da noite e as suas Sessões ficam aqui.')
    expect(html).not.toContain('Entre com a sua conta Google')
  })

  it('links to the example Cartaz, above the sign-in card', () => {
    const html = renderToStaticMarkup(<Login />)
    const example = html.indexOf('<a href="/exemplo"')
    expect(html).toMatch(/<a href="\/exemplo"[^>]*>Ver um exemplo<\/a>/u)
    expect(example).toBeGreaterThan(-1)
    expect(example).toBeLessThan(html.indexOf('<h1 id="entrar"'))
  })

  it('leaves the access line out when the refusal already says it', () => {
    expect(renderToStaticMarkup(<Login refusal="reivindicar" />)).not.toContain(
      LOGIN.access,
    )
  })
})

describe('the Trakt connection screen', () => {
  it('says the connection is off, with nothing to submit', () => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'unavailable' }} />,
    )
    expect(html).toContain('A conexão com o Trakt está indisponível.')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('role="alert"')
  })

  it('leads a visitor to the Google sign-in for Trakt', () => {
    expect(
      renderToStaticMarkup(<TraktScreen page={{ status: 'login' }} />),
    ).toMatch(/<a href="\/auth\/google"[^>]*>Entrar com Google<\/a>/)
  })

  it('asks for consent before connecting', () => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'disconnected', name: 'Iara' }} />,
    )
    expect(html).toContain('Iara')
    expect(html).toMatch(/<form[^>]* action="\/trakt\/conectar" method="post"/)
    expect(html).toMatch(
      /<input type="checkbox" required=""[^>]* name="consentir" value="sim"/,
    )
    expect(html).not.toContain('/trakt/desconectar')
    // The one name of the action, as Meu gosto and the import say (#348).
    expect(html).toMatch(/<button[^>]*>Conectar o Trakt<\/button>/)
  })

  it('splits what it reads from what it sends, and says where it leads (#274)', () => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'disconnected', name: 'Iara' }} />,
    )
    expect(html).toContain('O filmes lê do seu Trakt')
    expect(html).toContain('O filmes envia ao seu Trakt, ao salvar o Feedback')
    expect(html).toContain(
      'Depois você volta para esta página com a conta conectada',
    )
    expect(html).not.toContain('Importar e exportar</a>')
  })
})

describe('returning from Trakt and managing the connection', () => {
  it('has the way back to Importar e exportar for a Dono, in the app (#348)', () => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'connected', name: 'Iara' }} inApp />,
    )
    expect(html).toMatch(
      /<a href="\/meu-gosto\/importar"[^>]*>Importar e exportar<\/a>/,
    )
    expect(html).not.toContain('Créditos')
  })

  it('lets a connected Pessoa disconnect', () => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'connected', name: 'Iara' }} />,
    )
    expect(html).toMatch(
      /<form[^>]* action="\/trakt\/desconectar" method="post"/,
    )
    expect(html).not.toContain('consentir')
  })

  it.each([
    ['login', 'Entre com a sua conta Google.'],
    ['trakt', 'O Trakt não concluiu a conexão. Tente de novo.'],
    [
      'consentimento',
      'Marque a caixa para autorizar a leitura e o envio ao Trakt.',
    ],
  ] as const)('says why it failed: %s', (error, message) => {
    const html = renderToStaticMarkup(
      <TraktScreen page={{ status: 'login' }} error={error} />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain(message)
  })
})

it('starts the login with the title’s page it comes back to (#1175)', () => {
  expect(renderToStaticMarkup(<Login back="/filme/tt9000101" />)).toContain(
    'href="/auth/google?voltar=%2Ffilme%2Ftt9000101"',
  )
})
