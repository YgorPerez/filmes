import { moderationActionInput } from '#/content/social-inputs'
import { FLAG_REASONS as ENGINE_REASONS } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  FLAG_REASONS,
  moderationBack,
  moderationSearch,
  parseModeration,
  profilePath,
} from './moderation-form'

const form = (fields: Record<string, string>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return moderationActionInput.read(body)
}

describe('the Moderação forms', () => {
  it('read a Denúncia with its reason and text', () => {
    expect(
      parseModeration(
        form({
          acao: 'denunciar',
          alvo: 'profile:beto',
          motivo: 'other',
          texto: ' só links ',
        }),
      ),
    ).toEqual({
      kind: 'flag',
      target: 'profile:beto',
      reason: 'other',
      text: 'só links',
    })
    expect(
      parseModeration(form({ acao: 'denunciar', alvo: 'profile:beto' })),
    ).toBeUndefined()
    expect(
      parseModeration(
        form({ acao: 'denunciar', alvo: 'beto', motivo: 'spam' }),
      ),
    ).toBeUndefined()
  })

  it('read a block, an unblock and the admins’ three answers', () => {
    expect(parseModeration(form({ acao: 'bloquear', perfil: 'beto' }))).toEqual(
      { kind: 'block', handle: 'beto' },
    )
    expect(
      parseModeration(form({ acao: 'desbloquear', perfil: 'beto' })),
    ).toEqual({ kind: 'unblock', handle: 'beto' })
    expect(parseModeration(form({ acao: 'bloquear' }))).toBeUndefined()
    expect(
      parseModeration(form({ acao: 'ocultar', denuncia: '000001' })),
    ).toEqual({ kind: 'hide', id: '000001' })
    expect(
      parseModeration(form({ acao: 'manter', denuncia: '000001' })),
    ).toEqual({ kind: 'dismiss', id: '000001' })
    expect(
      parseModeration(form({ acao: 'ocultar-perfil', denuncia: '000001' })),
    ).toEqual({ kind: 'profile-hide', id: '000001' })
    expect(parseModeration(form({ acao: 'manter', denuncia: '../x' }))).toBe(
      undefined,
    )
    expect(parseModeration(form({ acao: 'apagar' }))).toBeUndefined()
  })
})

describe('an admin’s Ocultar of an item', () => {
  it('read an admin’s Ocultar of an item, with the reason its author reads', () => {
    expect(
      parseModeration(
        form({
          acao: 'ocultar-item',
          alvo: 'comment:2026-11-20-1',
          motivo: 'spam',
        }),
      ),
    ).toEqual({
      kind: 'hide-target',
      target: 'comment:2026-11-20-1',
      reason: 'spam',
    })
    expect(
      parseModeration(
        form({ acao: 'ocultar-item', alvo: 'comment:2026-11-20-1' }),
      ),
    ).toBeUndefined()
  })
})

describe('where the Moderação forms go back', () => {
  it('go back only to a page of the site that shows them', () => {
    expect(moderationBack(form({ voltar: '/u/beto' }))).toBe('/u/beto')
    // A watch of the Histórico and an import day (#1747).
    for (const voltar of [
      '/u/beto/historico/ja_visto%3A0123456789ab',
      '/u/beto/historico/letterboxd.2023-03-12',
    ])
      expect(moderationBack(form({ voltar }))).toBe(voltar)
    expect(
      moderationBack(form({ voltar: '/u/beto/historico/x%2F%2Fhost' })),
    ).toBe('/meu-gosto')
    expect(moderationBack(form({ voltar: '/meu-gosto' }))).toBe('/meu-gosto')
    expect(moderationBack(form({ voltar: '/operacoes' }))).toBe('/operacoes')
    for (const voltar of [
      '/u/ana/diario/2026-11-20-1',
      '/u/ana/lista/0a1b2c3d4e',
      '/u/ana/viu/tt9000101',
    ])
      expect(moderationBack(form({ voltar }))).toBe(voltar)
    for (const voltar of [
      '//evil.example',
      'https://evil.example',
      '/sair',
      '/u/ana/sessoes/1',
    ])
      expect(moderationBack(form({ voltar }))).toBe('/meu-gosto')
    expect(moderationBack(form({}))).toBe('/meu-gosto')
  })

  it('keep only a notice or a reason the pages know', () => {
    expect(
      moderationSearch({ moderacao: 'bloqueado', 'moderacao-erro': 'texto' }),
    ).toEqual({ moderacao: 'bloqueado', 'moderacao-erro': 'texto' })
    expect(moderationSearch({ moderacao: '<b>', 'moderacao-erro': 3 })).toEqual(
      { moderacao: undefined, 'moderacao-erro': undefined },
    )
  })

  it('offer the engine’s reasons', () => {
    expect(FLAG_REASONS).toEqual(ENGINE_REASONS)
  })

  it('give the address of a Perfil', () => {
    expect(profilePath('beto')).toBe('/u/beto')
  })
})
