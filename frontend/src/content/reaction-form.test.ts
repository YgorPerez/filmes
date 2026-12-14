import { reactionsInput } from '#/content/social-inputs'
import { describe, expect, it } from 'vite-plus/test'
import {
  commentParam,
  diaryEntryPath,
  isReactionAnswer,
  parseReactionForm,
  reactionsHref,
  watchedPath,
} from './reaction-form'

const form = (fields: Record<string, string>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return reactionsInput.read(body)
}

describe('the forms of Curtidas and comments', () => {
  it('reads each post, with the page it goes back to', () => {
    const back = '/u/ana/diario/2026-11-20-1'
    expect(
      parseReactionForm(
        form({ acao: 'curtir', alvo: 'list:00ab12', voltar: back }),
      ),
    ).toEqual({ kind: 'heart', target: 'list:00ab12', back })
    expect(
      parseReactionForm(
        form({ acao: 'descurtir', alvo: 'diary:2026-11-20-1', voltar: back }),
      ),
    ).toEqual({ kind: 'unheart', target: 'diary:2026-11-20-1', back })
    expect(
      parseReactionForm(
        form({
          acao: 'comentar',
          alvo: 'diary:2026-11-20-1',
          texto: ' Oi ',
          voltar: back,
        }),
      ),
    ).toEqual({
      kind: 'comment',
      target: 'diary:2026-11-20-1',
      text: ' Oi ',
      back,
    })
    expect(
      parseReactionForm(
        form({ acao: 'editar-comentario', id: '2026-11-20-3', voltar: back }),
      ),
    ).toEqual({ kind: 'edit', id: '2026-11-20-3', text: '', back })
    expect(
      parseReactionForm(
        form({ acao: 'apagar-comentario', id: '2026-11-20-3', voltar: back }),
      ),
    ).toEqual({ kind: 'remove', id: '2026-11-20-3', back })
  })
})

describe('reaction return paths and watched films', () => {
  it('refuses a way back to another site and fields the page never sends', () => {
    for (const voltar of [
      '//evil.example',
      'https://evil.example',
      '/u?x=1',
      '',
    ])
      expect(
        parseReactionForm(form({ acao: 'curtir', alvo: 'list:1', voltar })),
      ).toBeNull()
    expect(parseReactionForm(form({ acao: 'curtir', voltar: '/' }))).toBeNull()
  })

  it('takes a film she watched as a target, from its page (#1682)', () => {
    const back = watchedPath('ana', 'tt9000101')
    expect(back).toBe('/u/ana/viu/tt9000101')
    expect(
      parseReactionForm(
        form({ acao: 'curtir', alvo: 'seen:ana.tt9000101', voltar: back }),
      ),
    ).toEqual({ kind: 'heart', target: 'seen:ana.tt9000101', back })
    for (const alvo of ['seen:ana', 'seen:ana.tt1.tt2', 'seen:.tt1'])
      expect(
        parseReactionForm(form({ acao: 'curtir', alvo, voltar: back })),
      ).toBeNull()
  })
})

describe('where a post goes back', () => {
  it('goes back with the answer, the open form and the place', () => {
    expect(reactionsHref('/u/ana/diario/1')).toBe('/u/ana/diario/1')
    expect(
      reactionsHref('/u/ana/diario/1', {
        answer: 'pedido',
        editing: '2026-11-20-1',
        at: 'comentarios',
      }),
    ).toBe('/u/ana/diario/1?reacao=pedido&comentario=2026-11-20-1#comentarios')
    expect(diaryEntryPath('ana', '2026-11-20-1')).toBe(
      '/u/ana/diario/2026-11-20-1',
    )
    expect(isReactionAnswer('apagado')).toBe(true)
    expect(isReactionAnswer('x')).toBe(false)
    expect(commentParam('2026-11-20-1')).toBe('2026-11-20-1')
    expect(commentParam('../x')).toBeUndefined()
  })
})
