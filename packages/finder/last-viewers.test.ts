import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { finderClient } from './client.ts'
import { pickerStart, readLastViewers } from './last-viewers.ts'

const profiles = ['bruno', 'iara', 'teo'].map((person) => ({ person }))

await test('the picker starts on the last profile, or on the first without one', () => {
  assert.deepEqual(
    pickerStart(profiles, { people: ['iara'], chooser: 'iara' }),
    {
      focus: 'iara',
    },
  )
  assert.deepEqual(pickerStart(profiles), { focus: 'bruno' })
  assert.deepEqual(
    pickerStart(profiles, { people: ['vera'], chooser: 'vera' }),
    { focus: 'bruno' },
  )
})

await test('a group opens marked with who chose, minus who left the Casa', () => {
  assert.deepEqual(
    pickerStart(profiles, { people: ['teo', 'iara'], chooser: 'iara' }),
    { ids: ['teo', 'iara'], who: 'iara' },
  )
  assert.deepEqual(
    pickerStart(profiles, { people: ['teo', 'vera', 'iara'], chooser: 'vera' }),
    { ids: ['teo', 'iara'], who: 'teo' },
  )
  assert.deepEqual(
    pickerStart(profiles, { people: ['teo', 'vera'], chooser: 'vera' }),
    { focus: 'teo' },
  )
})

await test('a stored choice counts only for its own Casa', () => {
  const stored = JSON.stringify({
    household: 'casa',
    people: ['bruno', 'iara'],
    chooser: 'iara',
  })
  assert.deepEqual(readLastViewers(stored, 'casa'), {
    people: ['bruno', 'iara'],
    chooser: 'iara',
  })
  assert.equal(readLastViewers(stored, 'outra'), undefined)
  assert.equal(readLastViewers('{', 'casa'), undefined)
  assert.equal(
    readLastViewers({ household: 'casa', people: [1] }, 'casa'),
    undefined,
  )
})

await test('each device sends its choice and gets it back with the profiles', async () => {
  const devices = ['sala', 'quarto'].map(() => {
    let stored: unknown
    return finderClient(async (action, body) => {
      if (action === 'ultimo') stored = body
      if (action === 'perfis')
        return { household: 'casa', profiles: [], last: stored }
      return {}
    })
  })
  const [room, bedroom] = devices
  await room!.remember('casa', [{ person: 'bruno' }, { person: 'iara' }], {
    person: 'iara',
  })
  await bedroom!.remember('casa', [{ person: 'teo' }], { person: 'teo' })
  const last = async (device: typeof room) => {
    const screen = await device!.home()
    return screen.kind === 'profiles' ? screen.last : undefined
  }
  assert.deepEqual(await last(room), {
    people: ['bruno', 'iara'],
    chooser: 'iara',
  })
  assert.deepEqual(await last(bedroom), { people: ['teo'], chooser: 'teo' })
})
