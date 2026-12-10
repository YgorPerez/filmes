// @vitest-environment jsdom
// The Como foi page (#581): the one-tap Nota and its answer.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { QuickReaction } from './quick-reaction'
import { GUEST_IMPORT } from './guest-link.copy'
import { QUICK_REACTION } from './quick-reaction.copy'

afterEach(cleanup)

const FILM = {
  state: 'film',
  name: 'Teo',
  film: { id: 'tt9000101', title: 'O Farol de Areia', poster: null },
  rating: null,
  session: null,
  taste: null,
} as const

const props = {
  action: '/como-foi/s/teo/enviar',
  chave: 'k',
  change: '/como-foi/s/teo?chave=k&mudar=1',
}

it('posts one of ten Notas or Não vi with the key', () => {
  const { container } = render(<QuickReaction {...props} view={FILM} failed />)
  const form = container.querySelector('form')!
  expect(form.getAttribute('action')).toBe(props.action)
  expect(new FormData(form).get('chave')).toBe('k')
  const eight = screen.getByRole('button', { name: 'Nota 8' })
  expect([eight.getAttribute('name'), eight.getAttribute('value')]).toEqual([
    'nota',
    '8',
  ])
  expect(
    screen
      .getByRole('button', { name: QUICK_REACTION.notSeen })
      .getAttribute('value'),
  ).toBe('nao-vi')
  expect(screen.getByRole('alert').textContent).toBe(QUICK_REACTION.failed)
})

it('says what was noted, with Mudar, and asks again when changing', () => {
  const { rerender } = render(
    <QuickReaction {...props} view={{ ...FILM, rating: 8 }} />,
  )
  expect(screen.getByRole('status').textContent).toBe('Anotado: 8 de 10')
  expect(
    screen
      .getByRole('link', { name: QUICK_REACTION.change })
      .getAttribute('href'),
  ).toBe(props.change)
  expect(
    screen.queryByRole('link', { name: QUICK_REACTION.session }),
  ).toBeNull()

  rerender(<QuickReaction {...props} view={FILM} notSeen />)
  expect(screen.getByRole('status').textContent).toBe(
    QUICK_REACTION.notSeenDone,
  )

  rerender(
    <QuickReaction
      {...props}
      view={{ ...FILM, rating: 8, session: '/sessoes/s' }}
      changing
    />,
  )
  expect(screen.getAllByRole('button', { name: /^Nota \d+$/u })).toHaveLength(
    10,
  )
  // Mudar marks her saved Nota, and only it (#1074).
  const pressed = screen
    .getAllByRole('button', { name: /^Nota \d+$/u })
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
  expect(pressed.map((b) => b.getAttribute('value'))).toEqual(['8'])
})

it('offers a guest her Letterboxd or Trakt once her Nota is in (#1295)', () => {
  const taste = '/participar/importar?sessao=s&chave=k&presente=teo'
  const asking = render(<QuickReaction {...props} view={{ ...FILM, taste }} />)
  expect(screen.queryByRole('link', { name: GUEST_IMPORT.invite })).toBeNull()
  asking.unmount()
  render(<QuickReaction {...props} view={{ ...FILM, rating: 8, taste }} />)
  expect(
    screen
      .getByRole('link', { name: GUEST_IMPORT.invite })
      .getAttribute('href'),
  ).toBe(taste)
})
