import { pairTv } from '@filmes/engine'
import { finderClient } from '@filmes/finder/client'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvCasa } from '../../test/finder'

test('two devices recover independent ratings after a failed write and a lost reply', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const paired = await engine.run(pairTv(tvCasa), { owner: 'bruno' })
  if (paired.exitCode !== 0) throw new Error('Second pairing failed')
  const second = paired.output.deviceToken
  expect(second).not.toBe(deviceToken)
  const film = 'tt9000403'
  let connection: 'offline' | 'lost reply' | 'online' = 'offline'
  const open = (token: string) =>
    finderClient(async (action, body) => {
      if (token === deviceToken && connection === 'offline')
        throw new Error('Offline')
      const response = await api(action, token, body)
      expect(response.status).toBe(200)
      if (token === deviceToken && connection === 'lost reply')
        throw new Error('Lost reply')
      return response.json()
    })
  const phone = open(deviceToken)
  const tv = open(second)
  const save = () => phone.watched(film, ['iara'], { iara: 8 })
  await expect(save()).rejects.toThrow('Offline')
  await tv.watched(film, ['bruno'], { bruno: 6 })
  expect((await tv.title('iara', film)).you?.rating).toBeUndefined()
  connection = 'lost reply'
  await expect(save()).rejects.toThrow('Lost reply')
  expect((await tv.title('iara', film)).you?.rating).toBe(8)
  connection = 'online'
  for (const token of [deviceToken, second]) {
    const restarted = open(token)
    expect((await restarted.title('bruno', film)).you?.rating).toBe(6)
    expect((await restarted.title('iara', film)).you?.rating).toBe(8)
  }
})
