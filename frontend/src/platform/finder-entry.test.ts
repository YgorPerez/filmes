import { childBirthYearSet } from '@filmes/engine'
import { finderClient } from '@filmes/finder/client'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, setFinderPin } from '../../test/finder'

// The paired device keeps a successful unlock until the next profile
// request. Its remembered viewers are a suggestion, never a proof.
async function protectedHousehold(fixture: ReturnType<typeof useFixture>) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const owner = { owner: 'bruno' }
  expect(
    (
      await engine.run(
        childBirthYearSet({ person: 'teo', birthYear: 2013 }),
        owner,
      )
    ).exitCode,
  ).toBe(0)
  await setFinderPin(engine, 'teo', '0468')
  let token = deviceToken
  let last: unknown
  const device = finderClient(async (action, body) => {
    if (action === 'ultimo') {
      last = body
      return {}
    }
    if (action === 'perfis') token = deviceToken
    const response = await api(action, token, body)
    if (!response.ok) throw new Error(String(response.status))
    const result = (await response.json()) as { unlock?: string }
    if (action === 'desbloquear') token = deviceToken + '.' + result.unlock
    return action === 'perfis' ? { ...result, last } : result
  })
  return { engine, device }
}

test('the phone opens its Conta, and with a PIN on the last person both ask who it is', async () => {
  const { engine, device } = await protectedHousehold(useFixture())
  const account = {
    access: async () => ({ signedIn: true }),
    profile: async () => ({ profile: { handle: 'bruno' } }),
  }
  const phone = await device.startPhone(account)
  if (phone.kind !== 'profiles' || !('start' in phone))
    throw new Error('missing personal entry')
  expect(phone.start?.chooser.person).toBe('bruno')
  const child = phone.profiles.find((p) => p.person === 'teo')
  expect(child?.child).toBeTruthy()
  expect(child?.locked).toBe(true)
  await expect(device.shelf('teo')).rejects.toThrow('400')
  await expect(device.unlock('teo', '0000')).rejects.toThrow('403')
  await expect(device.shelf('teo')).rejects.toThrow('400')
  await device.unlock('teo', '0468')
  await expect(device.shelf('teo')).resolves.toHaveProperty('home')
  await device.remember(phone.household, [{ person: 'teo' }], { person: 'teo' })
  const tv = await device.home()
  expect(tv).toMatchObject({
    kind: 'profiles',
    last: { people: ['teo'], chooser: 'teo' },
  })
  expect(tv).not.toHaveProperty('start')
  await expect(device.shelf('teo')).rejects.toThrow('400')
  await setFinderPin(engine, 'bruno', '1357')
  const keeper = await device.startPhone(account)
  expect(keeper).toMatchObject({
    kind: 'profiles',
    profiles: expect.arrayContaining([
      expect.objectContaining({ person: 'bruno', locked: true }),
    ]),
    last: { chooser: 'teo' },
  })
  // Nobody is let in before a PIN.
  expect(keeper).toHaveProperty('start', undefined)
  await expect(device.shelf('bruno')).rejects.toThrow('400')
  await device.unlock('bruno', '1357')
  await expect(device.shelf('bruno')).resolves.toHaveProperty('home')
  await expect(device.shelf('teo')).rejects.toThrow('400')
})
