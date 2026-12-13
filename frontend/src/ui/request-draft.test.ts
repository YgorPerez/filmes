import { describe, expect, it } from 'vite-plus/test'
import {
  mergeRequestDraft,
  parseRequestDraft,
  type RequestDraft,
} from './request-draft'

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
