// @vitest-environment jsdom
// Moderação's pieces (#604): what each says and what each form posts.
import type { FlagView } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { BlockedPeople } from './blocked-people'
import { CommentModeration } from './comment-moderation'
import { FlagsQueue } from './flags-queue'
import { HiddenNotice } from './hidden-notice'
import { ModerationStatus } from './moderation-status'
import { targetLabel, targetSubject } from './moderation.copy'
import { ProfileModeration } from './profile-moderation'
import { comment } from './reactions.fixture'

afterEach(cleanup)

/** Each hidden field of the form around `element`, by name. */
const fieldsOf = (element: HTMLElement) =>
  Object.fromEntries(
    new FormData(element.closest('form') ?? undefined).entries(),
  )

const FLAG: FlagView = {
  id: '000007',
  reporter: 'ana',
  reporterName: 'Ana',
  target: 'profile:beto',
  owner: 'beto',
  ownerName: 'Beto',
  reason: 'spam',
  text: '',
  on: '2026-11-20',
  status: 'open',
}

describe('ProfileModeration', () => {
  it('reports and blocks the Perfil, back to it', () => {
    render(
      <ProfileModeration
        profile={{ handle: 'beto', name: 'Beto' }}
        viewer="ana"
      />,
    )
    const send = screen.getByRole('button', {
      name: 'Enviar denúncia',
      hidden: true,
    })
    expect(fieldsOf(send)).toEqual({
      voltar: '/u/beto',
      acao: 'denunciar',
      alvo: 'profile:beto',
      texto: '',
    })
    const block = screen.getAllByRole('button', {
      name: 'Bloquear',
      hidden: true,
    })[1]!
    expect(fieldsOf(block)).toEqual({
      voltar: '/u/beto',
      acao: 'bloquear',
      perfil: 'beto',
    })
  })

  it('shows nothing on her own Perfil, nor to nobody', () => {
    const { container, rerender } = render(
      <ProfileModeration
        profile={{ handle: 'beto', name: 'Beto' }}
        viewer="beto"
      />,
    )
    expect(container.innerHTML).toBe('')
    rerender(
      <ProfileModeration
        profile={{ handle: 'beto', name: 'Beto' }}
        viewer={null}
      />,
    )
    expect(container.innerHTML).toBe('')
  })
})

const said = comment()
const back = '/u/ana/diario/2026-11-20-1'

describe('CommentModeration', () => {
  it('reports someone else’s comment, back to its page', () => {
    render(
      <CommentModeration
        said={said}
        owner={{ person: 'carla', admin: false }}
        back={back}
      />,
    )
    expect(screen.getByText('Denunciar o comentário de Beto?')).toBeDefined()
    const send = screen.getByRole('button', {
      name: 'Enviar denúncia',
      hidden: true,
    })
    expect(fieldsOf(send)).toEqual({
      voltar: back,
      acao: 'denunciar',
      alvo: `comment:${said.id}`,
      texto: '',
    })
    expect(screen.queryAllByRole('button', { name: 'Ocultar' })).toEqual([])
  })

  it('lets an admin hide it, unless it is hidden already', () => {
    const { rerender } = render(
      <CommentModeration
        said={said}
        owner={{ person: 'dora', admin: true }}
        back={back}
      />,
    )
    const hide = screen.getAllByRole('button', {
      name: 'Ocultar',
      hidden: true,
    })[1]!
    expect(fieldsOf(hide)).toEqual({
      voltar: back,
      acao: 'ocultar-item',
      alvo: `comment:${said.id}`,
    })
    rerender(
      <CommentModeration
        said={{ ...said, hidden: { on: '2026-11-20', reason: 'Spam' } }}
        owner={{ person: 'dora', admin: true }}
        back={back}
      />,
    )
    expect(
      screen.queryAllByRole('button', { name: 'Ocultar', hidden: true }),
    ).toEqual([])
  })
})

describe('CommentModeration, by who looks', () => {
  it('shows nothing on her own comment, nor to nobody', () => {
    const { container, rerender } = render(
      <CommentModeration
        said={said}
        owner={{ person: 'beto', admin: true }}
        back={back}
      />,
    )
    expect(container.innerHTML).toBe('')
    rerender(<CommentModeration said={said} owner={null} back={back} />)
    expect(container.innerHTML).toBe('')
  })

  it('names each kind of target in the queue', () => {
    for (const [target, label] of [
      ['diary:2026-11-20-1', 'Entrada do Diário de Beto'],
      ['list:0a1b2c3d4e', 'Lista de Beto'],
      ['comment:2026-11-20-1', 'Comentário de Beto'],
    ] as const)
      expect(targetLabel(target, 'Beto')).toBe(label)
    // A kind this page does not know yet: the target itself.
    expect(targetLabel('song:x', 'Beto')).toBe('song:x')
    expect(targetSubject('song:x', 'Beto')).toBe('song:x')
  })
})

describe('FlagsQueue', () => {
  it('posts each answer with the Denúncia, back to Operações', () => {
    render(
      <FlagsQueue
        flags={[
          { ...FLAG, text: 'só links' },
          { ...FLAG, id: '000008', target: 'list:0a1b2c3d4e' },
        ]}
      />,
    )
    const profile = screen.getByRole('listitem', { name: 'Perfil de Beto' })
    expect(within(profile).getByRole('link')).toHaveProperty(
      'pathname',
      '/u/beto',
    )
    expect(profile.textContent).toContain('“só links”')
    expect(
      fieldsOf(within(profile).getByRole('button', { name: 'Manter' })),
    ).toEqual({ acao: 'manter', denuncia: '000007', voltar: '/operacoes' })
    const item = screen.getByRole('listitem', { name: 'Lista de Beto' })
    expect(within(item).queryByRole('link')).toBeNull()
    expect(
      fieldsOf(within(item).getByRole('button', { name: 'Ocultar' })),
    ).toEqual({ acao: 'ocultar', denuncia: '000008', voltar: '/operacoes' })
  })

  it('says when there is none, or when it cannot read them', () => {
    const { rerender } = render(<FlagsQueue flags={[]} />)
    expect(screen.getByText('Nenhuma denúncia aberta.')).toBeTruthy()
    rerender(<FlagsQueue flags={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      'Não deu para ler as denúncias',
    )
  })
})

describe('BlockedPeople', () => {
  it('unblocks each, back to Meu gosto', () => {
    render(
      <BlockedPeople
        people={[{ handle: 'beto', name: 'Beto', since: '2026-11-20' }]}
      />,
    )
    expect(
      fieldsOf(screen.getByRole('button', { name: 'Desbloquear Beto' })),
    ).toEqual({ acao: 'desbloquear', perfil: 'beto', voltar: '/meu-gosto' })
  })

  it('says when there is none, or when it cannot read them', () => {
    const { rerender } = render(<BlockedPeople people={[]} />)
    expect(screen.getByText('Você não bloqueou ninguém.')).toBeTruthy()
    rerender(<BlockedPeople people={null} />)
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})

describe('the notices', () => {
  it('say what an admin hid, to her and to an admin', () => {
    const hidden = { on: '2026-11-20', reason: 'Spam' }
    const { rerender } = render(<HiddenNotice hidden={hidden} />)
    expect(screen.getByRole('alert').textContent).toContain(
      'Um admin ocultou seu Perfil',
    )
    rerender(<HiddenNotice hidden={hidden} forAdmin />)
    expect(screen.getByRole('alert').textContent).toContain(
      'Perfil oculto por um admin',
    )
  })

  it('say what the form did, the refusal first', () => {
    const { rerender, container } = render(<ModerationStatus />)
    expect(container.innerHTML).toBe('')
    rerender(<ModerationStatus notice="mantido" />)
    expect(screen.getByRole('status').textContent).toContain('dispensada')
    rerender(<ModerationStatus notice="mantido" refusal="falha" />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
