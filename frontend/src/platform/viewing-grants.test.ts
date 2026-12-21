import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice } from '../../test/finder'

test('departure grants only allow the original author to sync manual receipts until revocation', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { profiles, departure } = (await (
    await api('perfis', deviceToken, undefined, true)
  ).json()) as {
    profiles: { person: string; delivery: string; membership: string }[]
    departure: string
  }
  const { person, delivery, membership } = profiles.find(
    (p) => p.person === 'iara',
  )!
  const row = {
    person,
    membership,
    id: crypto.randomUUID(),
    film: 'tt9000403',
    day: '2026-09-14',
    at: Date.parse('2026-09-14T17:00Z'),
    manual: true,
    completed: true,
    position: 0,
    rating: 8,
  }
  const send = (changes: object = {}) =>
    api('sincronizar', delivery, { ...row, ...changes })
  expect((await api('perfis', delivery)).ok).toBe(false)
  expect((await api('sair', delivery, {})).ok).toBe(false)
  expect((await api('sincronizar', departure, row)).ok).toBe(false)
  expect((await send({ person: 'bruno' })).status).toBe(403)
  expect((await send({ membership: 'another' })).status).toBe(403)
  expect((await send({ manual: false })).status).toBe(403)
  expect((await send()).ok).toBe(true)
  expect((await send()).ok).toBe(true)
  expect((await api('sair', departure, {})).ok).toBe(true)
  expect((await api('perfis', deviceToken, undefined, true)).status).toBe(401)
  expect((await send({ id: crypto.randomUUID() })).ok).toBe(false)
})
