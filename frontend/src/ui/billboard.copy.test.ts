// The Cartaz's words: what a redo changed, what was marked, the bar's
// sentence, an empty Recomendação, the view's failures and the shelf
// label outside the Cartaz.
import { describe, expect, it } from 'vite-plus/test'
import { BILLBOARD } from './billboard.copy'
import { sessionLabel } from './billboard-request'

const { reply, view } = BILLBOARD

const NOTHING = {
  swap: [],
  never: [],
  seen: [],
  stars: [],
  comments: [],
  addition: '',
  moods: null,
}

describe('the Cartaz copy', () => {
  it('says what a redo changed, or that the list stayed', () => {
    expect(BILLBOARD.redone(1, 2)).toBe('Refeito: 1 saiu, 2 novos.')
    expect(BILLBOARD.redone(0, 0)).toBe('Refeito: mesma lista.')
  })

  it('names what was marked, a line per kind', () => {
    expect(reply.marked(NOTHING)).toEqual([])
    expect(
      reply.marked({
        swap: ['Cais 2'],
        never: ['Quermesse'],
        seen: [{ title: 'Fronteira', people: ['Iara', 'Bruno'] }],
        stars: [{ title: 'Sal', stars: 4 }],
        comments: ['Cais', 'Sal'],
        addition: 'chegou a Ana',
        moods: ['leve', 'pra rir'],
      }),
    ).toEqual([
      'Trocar: Cais 2',
      'Nunca mais: Quermesse',
      'Já vi: Fronteira (Iara e Bruno)',
      'Estrelas: Sal 4★',
      'Comentário: Cais e Sal',
      'Acrescentar: “chegou a Ana”',
      'Clima: leve, pra rir',
    ])
    expect(reply.marked({ ...NOTHING, moods: [] })).toEqual(['Clima: nenhum'])
  })

  it('says the marks in a sentence, the Clima too', () => {
    expect(
      reply.summary({
        swap: 0,
        never: 0,
        seen: 0,
        stars: 1,
        comments: 2,
        addition: true,
        mood: true,
      }),
    ).toBe('estrelas em 1 filme, 2 comentários, o acrescentar e outro Clima')
  })

  it('says why no film passed, without the minimum IMDb rating', () => {
    expect(view.empty(['até 1h30', 'nota 7+ no IMDb', 'sem lento'])).toBe(
      'Nenhum filme passou nos limites deste pedido (até 1h30 · sem lento). Peça no chat com mais tempo ou menos limites.',
    )
    expect(view.empty(['até 20min', 'nota 7,5+ no IMDb'])).toBe(
      'Nenhum filme passou no limite até 20min. Peça no chat com mais tempo ou menos limites.',
    )
    expect(view.empty(['sem lento'])).toBe(
      'Nenhum filme passou no limite sem lento. Peça no chat com menos limites.',
    )
    expect(view.empty(['nota 7+ no IMDb'])).toBe(
      'Nenhum filme passou neste pedido. Peça outro no chat.',
    )
  })

  it('says why Enviar did not go', () => {
    expect(view.failed('unknown_session')).toBe(
      'Não achei essa Sessão. Peça a lista de novo no chat.',
    )
    expect(view.failed(null)).toBe(
      'Não consegui enviar. Tente de novo ou copie pro chat.',
    )
  })
})

describe('the shelf label outside the Cartaz (#272)', () => {
  it('says who, the duration, the Climas and the other Restrições, as the Cartaz', () => {
    expect(
      sessionLabel({
        attendees: [
          { name: 'Bruno', owner: true },
          { name: 'Iara', owner: false },
          { name: 'Teo', owner: false },
          { name: 'Rosa', owner: false },
        ],
        moods: ['leve'],
        constraints: ['até 2h', 'nada assustador'],
      }),
    ).toEqual(['Vocês quatro', 'até 2h', 'leve', 'nada assustador'])
    expect(
      sessionLabel({
        attendees: [{ name: 'Bruno', owner: true }],
        moods: [],
        constraints: [],
      }),
    ).toEqual(['Você'])
    expect(
      sessionLabel({
        attendees: [{ name: 'Iara', owner: false }],
        moods: [],
        constraints: [],
      }),
    ).toEqual(['Iara'])
  })
})
