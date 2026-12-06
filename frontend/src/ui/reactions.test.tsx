// @vitest-environment jsdom
// Curtidas and comments under an item (#602): the heart by who looks (her
// own item, nobody logged in, anyone else), what the last post said, the
// comments with Editar on hers, Apagar on hers or on any under her item, an
// Oculto one with its notice, the edit form in place, and the slot of the
// moderation.
import type { PublicCommentJson } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { ReactionsData } from '#/platform/reactions'
import { Reactions } from './reactions'
import { REACTIONS } from './reactions.copy'

afterEach(cleanup)

const said = (over: Partial<PublicCommentJson> = {}): PublicCommentJson => ({
  id: '2026-11-20-1',
  target: 'diary:2026-11-20-1',
  author: 'beto',
  name: 'Beto',
  text: 'Que farol!',
  written: '2026-11-20',
  edited: null,
  ...over,
})

const DATA: ReactionsData = {
  target: 'diary:2026-11-20-1',
  owner: 'ana',
  viewer: 'carla',
  hearts: 2,
  hearted: false,
  total: 2,
  more: false,
  comments: [
    said(),
    said({
      id: '2026-11-20-2',
      author: 'carla',
      name: 'Carla',
      text: 'Concordo.',
      edited: '2026-11-21',
    }),
  ],
}

const BACK = '/u/ana/diario/2026-11-20-1'

const show = (
  data: Partial<ReactionsData> = {},
  props: Partial<Parameters<typeof Reactions>[0]> = {},
) => render(<Reactions data={{ ...DATA, ...data }} back={BACK} {...props} />)

const comment = (name: string) =>
  screen.getByText(name, { selector: 'a' }).closest('li') as HTMLElement

describe('the heart', () => {
  it('hearts for anyone else, and takes the heart back once pressed', () => {
    show()
    const button = screen.getByRole('button', { name: /^Curtir.*2 curtidas$/ })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    const form = button.closest('form') as HTMLFormElement
    expect(new FormData(form).get('acao')).toBe('curtir')
    expect(new FormData(form).get('voltar')).toBe(BACK)
    cleanup()

    show({ hearted: true, hearts: 1 })
    const pressed = screen.getByRole('button', { name: /^Curtiu.*1 curtida$/ })
    expect(pressed.getAttribute('aria-pressed')).toBe('true')
    expect(
      new FormData(pressed.closest('form') as HTMLFormElement).get('acao'),
    ).toBe('descurtir')
  })

  it('only counts on her own item, and for nobody logged in, with the way in', () => {
    show({ viewer: 'ana' })
    expect(screen.queryByRole('button', { name: /Curtir/ })).toBeNull()
    expect(screen.getByText('2 curtidas')).toBeTruthy()
    cleanup()

    show({ viewer: null })
    expect(screen.queryByRole('button', { name: /Curtir/ })).toBeNull()
    expect(
      screen.getByRole('link', { name: REACTIONS.signIn }).getAttribute('href'),
    ).toBe('/entrar')
    expect(
      screen.queryByRole('form', { name: REACTIONS.comments.send }),
    ).toBeNull()
    expect(screen.queryByText(REACTIONS.comments.edit)).toBeNull()
  })
})

describe('the comments', () => {
  it('lists them oldest first, with Editar and Apagar on hers', () => {
    show()
    expect(
      screen.getByRole('heading', { name: /Comentários.*2 comentários/ }),
    ).toBeTruthy()
    const beto = within(comment('Beto'))
    expect(beto.getByText('Que farol!')).toBeTruthy()
    expect(beto.queryByText(REACTIONS.comments.edit)).toBeNull()
    expect(beto.queryByText(REACTIONS.comments.remove)).toBeNull()
    const carla = within(comment('Carla'))
    expect(carla.getByText(REACTIONS.comments.edited)).toBeTruthy()
    expect(
      carla
        .getByRole('link', { name: REACTIONS.comments.editLabel('Carla') })
        .getAttribute('href'),
    ).toBe(`${BACK}?comentario=2026-11-20-2#comentario-2026-11-20-2`)
    expect(carla.getByText(REACTIONS.comments.remove)).toBeTruthy()
    expect(
      screen.getByRole('form', { name: REACTIONS.comments.send }),
    ).toBeTruthy()
  })

  it('lets the item’s author remove any comment', () => {
    show({ viewer: 'ana' })
    for (const name of ['Beto', 'Carla'])
      expect(
        within(comment(name)).getByText(REACTIONS.comments.remove),
      ).toBeTruthy()
  })

  it('opens the edit form of hers in its place', () => {
    show({}, { editing: '2026-11-20-2' })
    const edit = screen.getByRole('form', {
      name: REACTIONS.comments.editTitle,
    })
    expect(within(edit).getByRole('textbox')).toHaveProperty(
      'value',
      'Concordo.',
    )
    expect(new FormData(edit as HTMLFormElement).get('acao')).toBe(
      'editar-comentario',
    )
  })
})

describe('what the comments say', () => {
  it('says what the last post did, or why not', () => {
    show({}, { answer: 'comentado' })
    expect(screen.getByRole('status').textContent).toMatch(
      REACTIONS.answers.comentado,
    )
    cleanup()
    show({}, { answer: 'pedido' })
    expect(screen.getByRole('alert').textContent).toMatch(
      REACTIONS.answers.pedido,
    )
  })

  it('says a comment is Oculto, says when there are more, and when there are none', () => {
    show({
      comments: [said({ hidden: { on: '2026-11-21', reason: 'spam' } })],
      total: 51,
      more: true,
    })
    expect(screen.getByRole('status').textContent).toMatch(
      /Oculto pela moderação/,
    )
    expect(screen.getByText(REACTIONS.comments.more)).toBeTruthy()
    cleanup()
    show({ comments: [], total: 0 })
    expect(screen.getByText(REACTIONS.comments.empty)).toBeTruthy()
  })

  it('puts the moderation of each comment in its slot, for someone logged in', () => {
    const moderation = (c: PublicCommentJson) => <span>Denunciar {c.name}</span>
    show({}, { moderation })
    expect(screen.getByText('Denunciar Beto')).toBeTruthy()
    cleanup()
    show({ viewer: null }, { moderation })
    expect(screen.queryByText('Denunciar Beto')).toBeNull()
  })
})
