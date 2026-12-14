// Which Programa the form still asks (#1103).
import { describe, expect, it } from 'vite-plus/test'
import { presetHolds } from './preset-summary'

describe('presetHolds', () => {
  it('holds while every field it set is asked, more besides', () => {
    expect(
      presetHolds(
        { moods: ['leve'], maxDuration: 110, noSad: true },
        { moods: ['leve', 'tenso'], maxDuration: 110, noSad: true },
      ),
    ).toBe(true)
    expect(presetHolds({ maxDuration: 110 }, { maxDuration: 120 })).toBe(false)
    expect(presetHolds({ moods: ['leve'] }, {})).toBe(false)
  })

  it('holds a child Programa at any age, not with no child', () => {
    expect(presetHolds({ child: 0 }, { child: 10 })).toBe(true)
    expect(presetHolds({ child: 0 }, {})).toBe(false)
  })

  it('reads “Só filmes que ninguém viu” as on unless turned off', () => {
    expect(presetHolds({ unseen: true }, {})).toBe(true)
    expect(presetHolds({ unseen: true }, { unseen: false })).toBe(false)
    expect(presetHolds({ unseen: false }, { unseen: false })).toBe(true)
  })

  it('wants Só o que temos and the Painel’s steps it set', () => {
    expect(presetHolds({ onlyOurs: {} }, { onlyOurs: {} })).toBe(true)
    expect(presetHolds({ onlyOurs: {} }, {})).toBe(false)
    expect(
      presetHolds({ panel: { popularity: 4 } }, { panel: { popularity: 4 } }),
    ).toBe(true)
    expect(presetHolds({ panel: { popularity: 4 } }, {})).toBe(false)
  })
})
