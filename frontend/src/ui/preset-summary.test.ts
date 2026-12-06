import { describe, expect, it } from 'vite-plus/test'
import { durationOf, presetSummary } from './preset-summary'
import { SESSIONS } from './sessions.copy'

const { night } = SESSIONS.form

describe('presetSummary', () => {
  it('says each Restrição a Programa or a Casa marks, after its Climas', () => {
    const said = presetSummary({
      moods: ['leve'],
      maxDuration: 120,
      noSlow: true,
      noViolence: true,
      noSad: true,
      unseen: true,
      onlyOurs: {},
    })
    expect(said).toBe(
      [
        'leve',
        'até 2h',
        night.noSlow,
        night.noViolence,
        night.noSad,
        night.unseen,
        night.onlyOurs,
      ].join(' · '),
    )
  })

  it('says nothing for a Programa that marks nothing', () => {
    expect(presetSummary({ moods: [], noMoods: [] })).toBe('')
  })
})

describe('durationOf', () => {
  it('says the maximum, the minimum (#540) or both', () => {
    expect(durationOf(90)).toBe('até 1h30')
    expect(durationOf(undefined, 45)).toBe('pelo menos 45min')
    expect(durationOf(120, 90)).toBe('de 1h30 a 2h')
    expect(durationOf(undefined)).toBeNull()
  })
})
