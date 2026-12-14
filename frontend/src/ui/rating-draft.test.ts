import { describe, expect, it } from 'vite-plus/test'
import {
  parseDraft,
  undoLast,
  withRating,
  withSkipped,
  withoutRating,
} from './rating-draft'
import {
  mergeRequestDraft,
  parseRequestDraft,
  type RequestDraft,
} from './request-draft'

// Dar notas's draft in the browser (#923): only what a draft holds is read
// back, and "Voltar ao anterior" brings the last film back to the card.

const EMPTY = { ratings: {}, skipped: [], sent: [], history: [] }
const CAIS = { id: 'tt9000301', title: 'Cais 3', year: 2019 }

describe('parseDraft', () => {
  it('keeps only a Nota of 1 to 10 with a title, on a film id', () => {
    const text = JSON.stringify({
      ratings: {
        tt1: { title: 'Um', rating: 8, year: 2001 },
        tt2: { title: 'Dois', rating: 8 },
        tt3: { title: 'Três', rating: 11 },
        tt4: { title: 'Quatro', rating: 7.5 },
        tt5: { rating: 6 },
        tt6: 'sete',
        Q7: { title: 'Sete', rating: 7 },
      },
      skipped: ['tt8', 9],
      sent: 'tt1',
      history: ['tt1', 'tt8'],
    })
    expect(parseDraft(text)).toEqual({
      ratings: {
        tt1: { title: 'Um', year: 2001, rating: 8 },
        tt2: { title: 'Dois', year: null, rating: 8 },
      },
      skipped: ['tt8'],
      sent: [],
      history: ['tt1', 'tt8'],
    })
  })

  it('reads nothing from no draft, a broken one or one of another shape', () => {
    expect(parseDraft(null)).toEqual(EMPTY)
    expect(parseDraft('{')).toEqual(EMPTY)
    expect(parseDraft('[1]')).toEqual(EMPTY)
    expect(parseDraft('{"ratings": []}')).toEqual(EMPTY)
  })
})

describe('the draft’s steps', () => {
  it('takes back the last Nota, then the last Não vi, then nothing', () => {
    const rated = withRating(withSkipped(EMPTY, 'tt2'), CAIS, 9)
    expect(rated.history).toEqual(['tt2', CAIS.id])
    const back = undoLast(rated)
    expect(back.ratings).toEqual({})
    expect(back.history).toEqual(['tt2'])
    const none = undoLast(back)
    expect(none.skipped).toEqual([])
    expect(undoLast(none)).toBe(none)
  })

  it('takes one film’s Nota out', () => {
    const rated = withRating(EMPTY, CAIS, 9)
    expect(withoutRating(rated, CAIS.id)).toEqual(EMPTY)
  })
})

const draft: RequestDraft = {
  controls: [
    { name: 'pedido', value: 'uma comédia' },
    { name: 'parecido', value: 'tt1' },
  ],
  step: 'parecido',
}

describe('Pedir filme draft', () => {
  it('keeps valid controls and the step, ignoring a broken saved value', () => {
    expect(parseRequestDraft(JSON.stringify(draft))).toEqual(draft)
    expect(parseRequestDraft('{')).toBeNull()
    expect(parseRequestDraft('{"controls":[]}')).toEqual({
      controls: [],
      step: 'quem',
    })
  })

  it('adds shortcut seeds to the saved values without removing existing ones', () => {
    expect(
      mergeRequestDraft(draft, { similar: 'tt1,tt2', people: 'iara' }),
    ).toEqual({
      controls: [
        { name: 'pedido', value: 'uma comédia' },
        { name: 'parecido', value: 'tt1,tt2' },
        { name: 'com~iara', value: 'so', checked: true },
      ],
      step: draft.step,
    })
  })
})
