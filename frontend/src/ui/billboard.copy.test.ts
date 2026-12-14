import { describe, expect, it } from 'vite-plus/test'
import { MODEL } from './billboard.fixture'
import {
  redoneSince,
  echoes,
  repeatsLabel,
  askedParts,
  sessionLabel,
} from './billboard-request'
import { BILLBOARD } from './billboard-lines'

{
  // "Refeito" since the version her reply answered (#1092): two replies at
  // once make two versions, and each Dona counts all of it.

  const seen = MODEL.dropped[0]!
  const swapped = {
    position: 2,
    id: 'tt9001107',
    title: 'Cais 2',
    cause: 'swapped' as const,
    reason: 'trocado',
  }

  /** v1 had 104, 1106 and 1107; v2 took 1106 out and brought 105; v3, the
   * Cartaz now, took 1107 out. */
  const THIRD = {
    ...MODEL,
    version: 3,
    earlier: [
      {
        version: 1,
        films: ['tt9000104', 'tt9001106', 'tt9001107'],
        dropped: [],
      },
      {
        version: 2,
        films: ['tt9000104', 'tt9001107', 'tt9000105'],
        dropped: [seen],
      },
    ],
    dropped: [swapped],
  }

  describe('Refeito (#1092)', () => {
    it('counts every version since the one she replied to', () => {
      const redone = redoneSince(THIRD, 1)
      expect(redone.left).toBe(2)
      expect(redone.dropped.map((d) => d.reason)).toEqual([
        'Iara já viu',
        'trocado',
      ])
      expect(redone.arrived).toBe(1)
    })

    it('counts this version alone when she replied to the one before, or no one says which', () => {
      for (const since of [2, undefined]) {
        const redone = redoneSince(THIRD, since)
        expect([redone.left, redone.arrived]).toEqual([1, 1])
        expect(redone.dropped).toEqual([swapped])
      }
    })

    it('counts nothing when her reply made no new version (#1286)', () => {
      expect(redoneSince(THIRD, 3)).toEqual({
        left: 0,
        dropped: [],
        arrived: 0,
      })
    })

    it('counts this version alone when the version she replied to is not kept', () => {
      const redone = redoneSince({ ...THIRD, earlier: undefined }, 1)
      expect([redone.left, redone.arrived]).toEqual([1, 1])
    })

    it('counts a film gone with no version saying why, and names no reason for it', () => {
      const v1 = THIRD.earlier[0]!
      const redone = redoneSince(
        {
          ...THIRD,
          earlier: [
            { ...v1, films: [...v1.films, 'tt9009999'] },
            THIRD.earlier[1]!,
          ],
        },
        1,
      )
      expect(redone.left).toBe(3)
      expect(redone.dropped.map((d) => d.reason)).toEqual([
        'Iara já viu',
        'trocado',
      ])
    })
  })
}

{
  // What the request's label leaves out of the acrescentares (#1352).

  describe('an acrescentar the label already says', () => {
    const items = ['Vocês dois', 'até 1h40', 'leve']

    it('is one of its items, or a time its duration says', () => {
      expect(echoes('Leve', items)).toBe(true)
      expect(echoes('algo mais curto, até 1h40', items)).toBe(true)
    })

    it('is not words the label does not say', () => {
      expect(echoes('nada de terror', items)).toBe(false)
      expect(echoes('até 2h', items)).toBe(false)
      expect(echoes('algo de 1999', items)).toBe(false)
    })
  })

  describe('her note when the label already says it (#1407)', () => {
    const items = ['Vocês três', 'até 1h40', 'leve', 'pra rir']

    it('repeats the label: the same facts, in her words', () => {
      expect(repeatsLabel('algo leve pra rir, até 1h40', items)).toBe(true)
      expect(repeatsLabel('Leve', items)).toBe(true)
    })

    it('says more than the label: kept', () => {
      expect(repeatsLabel('algo leve pra ver com a vó', items)).toBe(false)
      expect(repeatsLabel('um filme', items)).toBe(false)
    })
  })
}

{
  // The Cartaz's words: the bar's sentence and the shelf label outside the
  // Cartaz.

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
        askedParts({
          parts: ['até 2h', 'leve', 'pelo menos 1h30', 'até 1999'],
        }),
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
          parts: [
            'nota 8+ no IMDb',
            '5.000+ votos no IMDb',
            'entre 1940 e 1949',
          ],
        }),
      ).toEqual([
        'nota 8+ no IMDb',
        '5.000+ votos no IMDb',
        'entre 1940 e 1949',
      ])
    })
  })
}
