// The Cartaz's words: the bar's sentence and the shelf label outside the
// Cartaz.
import { describe, expect, it } from 'vite-plus/test'
import { BILLBOARD } from './billboard.copy'
import { askedParts, sessionLabel } from './billboard-request'

const { reply } = BILLBOARD

describe('the Cartaz copy', () => {
  it('says what a redo changed, or that the list stayed', () => {
    expect(BILLBOARD.redone(1, 2)).toBe('Refeito: 1 saiu, 2 novos.')
    expect(BILLBOARD.redone(0, 0)).toBe('Refeito: mesma lista.')
  })

  it('counts the marks in her words (#1409)', () => {
    expect(
      reply.summary({
        swap: 2,
        never: 1,
        seen: 1,
        stars: 0,
        comments: 0,
        addition: false,
        mood: false,
      }),
    ).toBe('2 trocados, 1 nunca mais e 1 já visto')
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
    ).toBe(
      '1 filme com estrelas, 2 comentários, 1 acréscimo ao pedido e 1 Clima novo',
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

describe('the duration on the label (#1298)', () => {
  it('says both ends once, and leaves a year alone', () => {
    expect(
      askedParts({ parts: ['até 2h', 'leve', 'pelo menos 1h30', 'até 1999'] }),
    ).toEqual(['de 1h30 a 2h', 'leve', 'até 1999'])
    expect(
      sessionLabel({
        attendees: [{ name: 'Bruno', owner: true }],
        moods: ['leve'],
        constraints: ['até 1999', 'pelo menos 1h30', 'até 2h'],
      }),
    ).toEqual(['Você', 'de 1h30 a 2h', 'leve', 'até 1999'])
  })
})

describe('the Cartaz label (#1092)', () => {
  it('leaves out the floor, never a Nota mínima or votes she asked', () => {
    expect(
      askedParts({
        parts: ['até 2h', 'nota 7+ no IMDb', 'leve'],
        floor: 'nota 7+ no IMDb',
      }),
    ).toEqual(['até 2h', 'leve'])
    expect(
      askedParts({
        parts: ['nota 8+ no IMDb', '5.000+ votos no IMDb', 'entre 1940 e 1949'],
      }),
    ).toEqual(['nota 8+ no IMDb', '5.000+ votos no IMDb', 'entre 1940 e 1949'])
  })
})
