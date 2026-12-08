// @vitest-environment jsdom
// The Stremio add-on on the pages (#698): her ficha, which connects and
// shows the new link once from the fragment, and the next-day questions.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import {
  STREMIO_CONNECTED,
  STREMIO_NEW,
  STREMIO_QUESTIONS,
} from './stremio.fixture'
import { StremioReminder, StremioSection } from './stremio'

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

it('a Pessoa without a link gets "Conectar ao Stremio" and the Trakt help', () => {
  render(<StremioSection slug="teo" panel={STREMIO_NEW} />)

  const button = screen.getByRole('button', { name: 'Conectar ao Stremio' })
  expect(button.closest('form')?.getAttribute('action')).toBe(
    '/pessoas/teo/stremio',
  )
  expect(screen.getByText(/ligue o Trakt no Stremio/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Desconectar' })).toBeNull()
})

it('on another Pessoa’s page, the ficha talks about her (#1101)', () => {
  render(<StremioSection slug="teo" name="Teo" panel={STREMIO_CONNECTED} />)

  expect(screen.getByText(/^Um add-on de Teo\./)).toBeTruthy()
  expect(screen.queryByText(/só seu/)).toBeNull()
  expect(screen.getByText(/o que Teo termina de ver/)).toBeTruthy()
  expect(screen.queryByText(/Você viu/)).toBeNull()
})

it('right after connecting, the link comes from the fragment, once', () => {
  window.history.replaceState(
    null,
    '',
    '/meu-gosto?stremio=conectado#stremio-link=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd',
  )

  render(
    <StremioSection
      slug="bruno"
      panel={STREMIO_CONNECTED}
      answer="conectado"
    />,
  )

  const install = screen.getByRole('link', { name: 'Instalar no Stremio' })
  expect(install.getAttribute('href')).toBe(
    'stremio://localhost:3000/stremio/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/manifest.json',
  )
  expect(
    (screen.getByLabelText('Endereço do add-on') as HTMLInputElement).value,
  ).toBe(
    'http://localhost:3000/stremio/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/manifest.json',
  )
  expect(window.location.hash).toBe('#stremio')
  expect(
    screen.getByRole('button', { name: 'Gerar um link novo' }),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Desconectar' })).toBeTruthy()
})

it('another Dono sees no buttons and no questions', () => {
  render(
    <StremioSection
      slug="vera"
      panel={{ ...STREMIO_CONNECTED, editable: false }}
    />,
  )

  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.getByText(/conecta o próprio Stremio/)).toBeTruthy()
})

it('asks about yesterday\'s film and an older one, each with a Nota or "Não vi"', () => {
  render(<StremioReminder slug="bruno" questions={STREMIO_QUESTIONS} />)

  expect(
    screen.getByText('Você viu Pequenos Milagres (2019) ontem?'),
  ).toBeTruthy()
  expect(
    screen.getByText('Você viu As Horas Lentas (2021) em 18 nov?'),
  ).toBeTruthy()
  const form = screen.getByRole('form', {
    name: 'Se viu Pequenos Milagres (2019)',
  })
  expect(form.getAttribute('action')).toBe('/pessoas/bruno/stremio')
  expect(within(form).getByRole('button', { name: 'Não vi' })).toBeTruthy()
  expect(
    (form.querySelector('input[name="voltar"]') as HTMLInputElement).value,
  ).toBe('inicio')
})

it('the home shows nothing without a question, and the answer when one came', () => {
  const none = { today: '2026-11-21', list: [] }
  const { container } = render(
    <StremioReminder slug="bruno" questions={none} />,
  )
  expect(container.innerHTML).toBe('')

  render(<StremioReminder slug="bruno" questions={none} answer="respondido" />)
  expect(screen.getByRole('status').textContent).toMatch(/Nota salva/)
})
