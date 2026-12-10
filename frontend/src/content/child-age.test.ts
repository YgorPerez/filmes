// A child's age (#1116): the forms' "por causa de" box (on, off, or a
// pick in Mais opções over it), the page's `nascimento`, and the rating
// mode starting at her ClassInd.
import { describe, expect, it } from 'vite-plus/test'
import { badgeForAge, ratingModeFor } from './gallery-rating'
import { parseAction } from './person-action'
import {
  draftOf,
  parseSessionEdit,
  parseSessionRequest,
  PRESENT_CHILD,
  PRESENT_CHILD_SHOWN,
  presetChildAge,
} from './session-request'

const form = (fields: ReadonlyArray<readonly [string, string]>) => {
  const data = new FormData()
  for (const [name, value] of fields) data.append(name, value)
  return data
}

const BASIC = [
  ['presentes', 'bruno'],
  ['presentes', 'teo'],
  ['regra', 'padrao'],
] as const

const childAsked = (fields: ReadonlyArray<readonly [string, string]>) => {
  const parsed = parseSessionRequest(form([...BASIC, ...fields]))
  return 'ok' in parsed ? parsed.ok.child : parsed
}

describe('the "por causa de" box', () => {
  it('checked asks her age; unchecked turns the Restrição off', () => {
    expect(
      childAsked([
        [PRESENT_CHILD_SHOWN, 'sim'],
        [PRESENT_CHILD, '9'],
      ]),
    ).toBe(9)
    expect(childAsked([[PRESENT_CHILD_SHOWN, 'sim']])).toBe(false)
  })

  it('without the box the form says nothing: the engine decides', () => {
    expect(childAsked([])).toBeUndefined()
  })

  it('an age picked in Mais opções wins over the box', () => {
    expect(
      childAsked([
        [PRESENT_CHILD_SHOWN, 'sim'],
        [PRESENT_CHILD, '9'],
        ['crianca', '12'],
      ]),
    ).toBe(12)
  })

  it('the edit form reads it the same', () => {
    const parsed = parseSessionEdit(
      form([
        ['presentes-campo', 'sim'],
        ['presentes', 'teo'],
        [PRESENT_CHILD_SHOWN, 'sim'],
      ]),
    )
    expect('ok' in parsed && parsed.ok.child).toBe(false)
  })

  it('a form coming back keeps the box, not a pick', () => {
    const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
    expect(draftOf(form([shown, [PRESENT_CHILD, '9']])).child).toBeUndefined()
    expect(draftOf(form([shown])).child).toBe(false)
    expect(
      draftOf(form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']])).child,
    ).toBe(12)
  })
})

describe('a child Programa’s age (#1276)', () => {
  const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
  it('starts on the box’s age, not the Programa’s L', () => {
    expect(presetChildAge(form([shown, [PRESENT_CHILD, '9']]), 0)).toBe(9)
  })
  it('keeps an age the Dono picked on the chips', () => {
    expect(
      presetChildAge(form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']]), 0),
    ).toBe(12)
  })
  it('is the Programa’s with no child marked, or the box off', () => {
    expect(presetChildAge(form([]), 0)).toBe(0)
    expect(presetChildAge(form([shown]), 0)).toBe(0)
  })
})

describe('nascimento', () => {
  it('reads the year, or `tirar`', () => {
    expect(
      parseAction(
        form([
          ['acao', 'nascimento'],
          ['ano', '2016'],
        ]),
      ),
    ).toEqual({
      kind: 'birthYear',
      birthYear: 2016,
    })
    expect(
      parseAction(
        form([
          ['acao', 'nascimento'],
          ['tirar', 'sim'],
        ]),
      ),
    ).toEqual({ kind: 'birthYear', birthYear: null })
    expect(
      parseAction(
        form([
          ['acao', 'nascimento'],
          ['ano', '16'],
        ]),
      ),
    ).toBeNull()
  })
})

describe('the rating mode of a child', () => {
  it('starts at the highest ClassInd at or under her age', () => {
    expect([0, 9, 10, 11, 12, 15, 17].map(badgeForAge)).toEqual([
      'L',
      'L',
      10,
      10,
      12,
      14,
      16,
    ])
    expect(ratingModeFor('teo', 9)).toBe(
      '/galeria/avaliar?classificacao=L&pessoa=teo',
    )
    expect(ratingModeFor('iara')).toBe('/galeria/avaliar?pessoa=iara')
  })
})
