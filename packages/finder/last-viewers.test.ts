import { launchPhoneViewing } from './handoff.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { personalClient } from './personal.ts'
import { finderClient } from './client.ts'
import {
  exitGuard,
  launchViewers,
  pickerStart,
  readLastViewers,
} from './last-viewers.ts'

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

await test('a group opens marked with who chose first, minus who left the Casa', () => {
  assert.deepEqual(
    pickerStart(profiles, { people: ['teo', 'iara'], chooser: 'iara' }),
    { ids: ['iara', 'teo'] },
  )
  assert.deepEqual(
    pickerStart(profiles, { people: ['teo', 'vera', 'iara'], chooser: 'vera' }),
    { ids: ['teo', 'iara'] },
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

const people = [
  { person: 'bruno' },
  { person: 'iara' },
  { person: 'teo', locked: true },
]

await test('the phone opens straight on the last profile or group', () => {
  assert.deepEqual(
    launchViewers(people, { people: ['iara'], chooser: 'iara' }),
    { viewers: [{ person: 'iara' }], chooser: { person: 'iara' } },
  )
  assert.deepEqual(
    launchViewers(people, { people: ['bruno', 'iara'], chooser: 'iara' }),
    {
      viewers: [{ person: 'iara' }, { person: 'bruno' }],
      chooser: { person: 'iara' },
    },
  )
})

await test('the phone asks only with no one to reopen or a PIN to type', () => {
  assert.equal(launchViewers(people), undefined)
  assert.equal(
    launchViewers(people, { people: ['vera'], chooser: 'vera' }),
    undefined,
  )
  assert.equal(
    launchViewers(people, { people: ['teo'], chooser: 'teo' }),
    undefined,
  )
  assert.equal(launchViewers(people, { people: [], chooser: '' }), undefined)
  assert.deepEqual(launchViewers([{ person: 'bruno' }]), {
    viewers: [{ person: 'bruno' }],
    chooser: { person: 'bruno' },
  })
})

await test('leaving the profile makes the next launch ask', async () => {
  let stored: unknown
  const client = finderClient(async (action, body) => {
    if (action === 'ultimo') stored = body
    return {}
  })
  await client.remember('casa', [{ person: 'iara' }], { person: 'iara' })
  await client.forget('casa')
  assert.equal(
    launchViewers(people, readLastViewers(stored, 'casa')),
    undefined,
  )
})

await test('Trocar perfil says nobody is in, and keeps who watched last', async () => {
  const sent: unknown[] = []
  const client = finderClient(async (action, body) => {
    sent.push([action, body])
    return {}
  })
  await client.leaveProfile()
  assert.deepEqual(sent, [
    ['ultimo', { people: [], chooser: '', switching: true }],
  ])
})

await test('Back at Início warns once, and a second Back soon after closes', () => {
  const exit = exitGuard()
  assert.equal(exit.press(1000), 'warn')
  assert.equal(exit.press(2500), 'exit')
  assert.equal(exit.press(10_000), 'warn')
  assert.equal(exit.press(13_000), 'warn')
  exit.reset()
  assert.equal(exit.press(13_500), 'warn')
})

await test('the Back that brought her to Início neither warns nor closes (#3327)', () => {
  const exit = exitGuard()
  exit.arrive(1000)
  assert.equal(exit.press(1400), 'stay')
  assert.equal(exit.press(1600), 'stay')
  assert.equal(exit.press(2000), 'warn')
  assert.equal(exit.press(2300), 'exit')
})

/** Her Conta on this phone, as the site answers for it. */
const signedInAs = (handle: string) =>
  personalClient(async (_, body) =>
    body.op === 'estado'
      ? { signedIn: true }
      : { profile: { handle }, lists: [] },
  )
/** The Casa, with who was in last on this phone. */
const casaAfter = (chooser?: string) =>
  finderClient(async () => ({
    household: 'casa',
    profiles: people,
    ...(chooser && { last: { household: 'casa', chooser, people: [chooser] } }),
  }))

await test('a phone with a Conta reopens on whoever was in last, and still knows whose the Conta is (#3680)', async () => {
  for (const [last, opens] of [
    ['bruno', 'bruno'],
    ['iara', 'iara'],
    // Gone from the Casa, or nobody remembered: the Conta's own.
    ['vera', 'iara'],
    [undefined, 'iara'],
  ] as const) {
    const screen = await casaAfter(last).startPhone(signedInAs('iara'))
    assert.ok('start' in screen)
    assert.deepEqual(screen.start?.viewers, [{ person: opens }])
    assert.equal(screen.verified, 'iara')
  }
})

await test('with a PIN on the last person the phone opens on the whole picker (#3680)', async () => {
  for (const [last, conta] of [
    ['teo', 'iara'],
    ['teo', 'teo'],
  ] as const) {
    const screen = await casaAfter(last).startPhone(signedInAs(conta))
    assert.equal(screen.kind, 'profiles')
    assert.ok('start' in screen)
    assert.equal(screen.start, undefined)
    assert.equal(screen.verified, conta)
    assert.equal(pickerStart(screen.profiles, screen.last).focus, 'teo')
  }
})

await test('a phone asks for a choice without a Conta of the Casa', async () => {
  const client = casaAfter('bruno')
  for (const handle of [null, 'vera', 'revoked']) {
    const account = personalClient(async (_, body) => {
      if (body.op === 'estado') return { signedIn: handle !== null }
      if (!handle || handle === 'revoked') throw new Error('No account')
      return { profile: { handle }, lists: [] }
    })
    const screen = await client.startPhone(account)
    assert.equal(screen.kind, 'profiles')
    assert.ok(!('start' in screen) || !screen.start)
    assert.equal(pickerStart(screen.profiles, screen.last).focus, 'bruno')
  }
})

await test('a Conta that never answers leaves the phone on the picker (#2885)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const client = finderClient(async () => ({
    household: 'casa',
    profiles: people,
  }))
  for (const silent of ['estado', 'ler']) {
    const account = personalClient(async (_, body) =>
      body.op === silent ? new Promise(() => {}) : { signedIn: true },
    )
    const launch = client.startPhone(account)
    // The reads before the wait settle first.
    await new Promise((resolve) => setImmediate(resolve))
    t.mock.timers.tick(10000)
    const screen = await launch
    assert.equal(screen.kind, 'profiles')
    assert.ok(!('start' in screen) || !screen.start)
  }
})

await test('with no answer from the site the phone opens on whom it last read, until her Conta is refused (#3199)', async () => {
  const client = finderClient(async () => ({
    household: 'casa',
    profiles: people,
  }))
  for (const { person, refused } of [
    { person: 'iara', refused: false },
    { person: 'teo', refused: false },
    { person: 'vera', refused: false },
    { person: 'iara', refused: true },
  ]) {
    let signedIn = true
    const account = personalClient(async (_, body) => {
      if (body.op === 'estado') return { signedIn, person }
      if (refused) signedIn = false
      throw new Error('Offline')
    })
    const screen = await client.startPhone(account)
    const start = 'start' in screen ? screen.start : undefined
    // Her own pages wait for the site to say it is her.
    assert.equal('verified' in screen ? screen.verified : undefined, undefined)
    assert.equal(
      start?.chooser.person,
      person === 'iara' && !refused ? 'iara' : undefined,
    )
  }
})

await test('a play link uses the confirmed account and leaves paired-only viewers in the picker', async () => {
  const client = finderClient(async () => ({
    household: 'casa',
    profiles: people,
  }))
  const account = {
    access: async () => ({ signedIn: true }),
    profile: async () => ({ profile: { handle: 'iara' } }),
  }
  const target = { film: 'tt9000102' }
  const personal = await launchPhoneViewing(client, account, undefined, target)
  assert.deepEqual(personal.viewing?.attendees, ['iara'])
  const paired = await launchPhoneViewing(client, undefined, undefined, target)
  assert.equal(paired.screen.kind, 'profiles')
  assert.equal(paired.viewing, undefined)
})

await test("another profile's place asks who is watching, and stays for her (#4937)", async () => {
  const client = finderClient(async (action) =>
    action === 'retomar'
      ? { error: 'other_profile', person: 'bruno' }
      : { household: 'casa', profiles: people },
  )
  const account = {
    access: async () => ({ signedIn: true }),
    profile: async () => ({ profile: { handle: 'iara' } }),
  }
  const { screen, opened } = await launchPhoneViewing(
    client,
    account,
    undefined,
    { film: 'tt9000102', handoff: 'h'.repeat(32), tv: true },
  )
  assert.equal(opened?.viewing, null)
  assert.equal(opened?.keep, true)
  assert.equal(screen.kind, 'profiles')
  assert.ok(!('start' in screen && screen.start))
})
