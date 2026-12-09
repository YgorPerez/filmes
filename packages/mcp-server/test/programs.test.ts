// Programa pessoal (#634): the Dono saves a Programa with `person`
// program_save, and `recommend` takes it by name like a fixed one.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

const FRIDAY = {
  name: 'Sexta curta',
  maxDuration: 110,
  language: 'pt',
}

describe('a personal Programa', () => {
  test('saved, recommend takes it by name', async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    const saved = await ok('person', {
      action: 'program_save',
      program: FRIDAY,
    })
    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 50,
      program: 'sexta CURTA',
    })

    assert.deepEqual(saved, {
      name: 'Sexta curta',
      fields: { maxDuration: 110, language: 'pt' },
      own: true,
    })
    assert.equal(output.constraints.duration.maxMinutes, 110)
    assert.ok('language' in output.constraints)
  })

  test('what the request says wins over the Programa', async () => {
    const { ok } = await connect(useFixture(), 'bruno')
    await ok('person', { action: 'program_save', program: FRIDAY })

    const output = await ok('recommend', {
      attendees: ['dono'],
      program: 'Sexta curta',
      maxDuration: 200,
    })

    assert.equal(output.constraints.duration.maxMinutes, 200)
  })

  test('removed, recommend no longer knows it', async () => {
    const { ok, error } = await connect(useFixture(), 'bruno')
    await ok('person', { action: 'program_save', program: FRIDAY })

    const removed = await ok('person', {
      action: 'program_remove',
      program: { name: 'Sexta curta' },
    })
    const failure = await error('recommend', {
      attendees: ['dono'],
      program: 'Sexta curta',
    })

    assert.deepEqual(removed, { removed: 'Sexta curta' })
    assert.equal(failure.error.code, 'unknown_program')
  })

  test('another Dono does not see it', async () => {
    const fixture = useFixture()
    const bruno = await connect(fixture, 'bruno')
    await bruno.ok('person', { action: 'program_save', program: FRIDAY })
    const vera = await connect(fixture, 'vera')

    const failure = await vera.error('recommend', {
      attendees: ['dono'],
      program: 'Sexta curta',
    })

    assert.equal(failure.error.code, 'unknown_program')
  })

  // Programas fixos (#1154): his version, hidden, restored.
  test('saved under a fixed name, recommend takes his version', async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    const saved = await ok('person', {
      action: 'program_save',
      program: { ...FRIDAY, name: 'Encontro' },
    })
    const output = await ok('recommend', {
      attendees: ['dono'],
      program: 'Encontro',
    })

    assert.deepEqual(saved, {
      name: 'Encontro',
      fields: { maxDuration: 110, language: 'pt' },
      own: true,
      overrides: true,
    })
    assert.equal(output.constraints.duration.maxMinutes, 110)
  })

  test('a fixed one removed is hidden for him, until restored', async () => {
    const fixture = useFixture()
    const { ok, error } = await connect(fixture, 'bruno')
    const asked = { attendees: ['dono'], program: 'Encontro' }

    const removed = await ok('person', {
      action: 'program_remove',
      program: { name: 'encontro' },
    })
    const hidden = await error('recommend', asked)
    const vera = await connect(fixture, 'vera')
    await vera.ok('recommend', asked)
    const restored = await ok('person', { action: 'program_restore' })
    await ok('recommend', asked)

    assert.deepEqual(removed, { removed: 'Encontro' })
    assert.equal(hidden.error.code, 'unknown_program')
    assert.deepEqual(restored, { restored: ['Encontro'] })
  })
})
