// Inscrições de aviso [pushSubscription] (#578, map #457): one per browser
// of a Pessoa, in `push/<slug>.json` on the DataStore. An endpoint belongs
// to one Pessoa at a time.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  deviceLabel,
  dropPushSubscription,
  pushSubscriptions,
  setPushKinds,
  subscribePush,
  takesKind,
  unsubscribePush,
  type NewPushSubscription,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const phone: NewPushSubscription = {
  endpoint: 'https://push.example/phone',
  keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
  device: 'Chrome no Android',
}

const laptop: NewPushSubscription = {
  endpoint: 'https://push.example/laptop',
  keys: { p256dh: 'BLaptopKey', auth: 'laptopAuth' },
  device: 'Firefox no Windows',
}

describe('Inscrição de aviso', () => {
  test('subscribing lists it with today’s date and every Aviso kind', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))

    expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([
      { ...phone, created_on: '2026-11-20', kinds: null },
    ])
    expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([])
    const file = JSON.parse(
      readFileSync(join(fixture.data, 'push/iara.json'), 'utf8'),
    )
    expect(file).toEqual([
      {
        endpoint: phone.endpoint,
        keys: phone.keys,
        created_on: '2026-11-20',
        device: phone.device,
      },
    ])
  })

  test('the same endpoint replaces its keys and keeps her kinds', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone), {
      FILMES_HOJE: '2026-11-18',
    })
    await fixture.ok(subscribePush('iara', laptop))
    await fixture.ok(setPushKinds('iara', phone.endpoint, ['reminder']))
    const renewed = { ...phone, keys: { p256dh: 'BNew', auth: 'newAuth' } }
    await fixture.ok(subscribePush('iara', renewed))

    expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([
      { ...renewed, created_on: '2026-11-18', kinds: ['reminder'] },
      { ...laptop, created_on: '2026-11-20', kinds: null },
    ])
  })

  test('subscribing the endpoint for another Pessoa moves it', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))
    await fixture.ok(setPushKinds('iara', phone.endpoint, []))
    await fixture.ok(subscribePush('bruno', phone))

    expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([])
    expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([
      { ...phone, created_on: '2026-11-20', kinds: null },
    ])
    expect(existsSync(join(fixture.data, 'push/iara.json'))).toBe(false)
  })

  test('unsubscribing takes only her endpoint', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))
    await fixture.ok(subscribePush('iara', laptop))
    await fixture.ok(unsubscribePush('iara', phone.endpoint))
    await fixture.ok(unsubscribePush('bruno', laptop.endpoint))

    expect(
      (await fixture.ok(pushSubscriptions('iara'))).map((s) => s.endpoint),
    ).toEqual([laptop.endpoint])
  })

  test('a gone endpoint is dropped from whoever has it', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))
    await fixture.ok(subscribePush('bruno', laptop))
    await fixture.ok(dropPushSubscription(laptop.endpoint))
    await fixture.ok(dropPushSubscription('https://push.example/unknown'))

    expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([])
    expect(await fixture.ok(pushSubscriptions('iara'))).toHaveLength(1)
  })

  test('kinds are checked, and only her own endpoint takes them', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))

    const unknownKind = await fixture.run(
      setPushKinds('iara', phone.endpoint, ['party']),
    )
    expect(unknownKind.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
    const notHers = await fixture.run(
      setPushKinds('bruno', phone.endpoint, ['reminder']),
    )
    expect(notHers.output).toMatchObject({ error: { code: 'not_found' } })
    const subscribeUnknown = await fixture.run(
      subscribePush('iara', { ...laptop, kinds: ['party'] }),
    )
    expect(subscribeUnknown.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
  })

  test('a null kinds takes every kind, a list only its own', async () => {
    const fixture = useFixture()
    const all = await fixture.ok(subscribePush('iara', phone))
    const none = await fixture.ok(setPushKinds('iara', phone.endpoint, []))

    expect(takesKind(all, 'reminder')).toBe(true)
    expect(takesKind(none, 'reminder')).toBe(false)
  })

  test('a file that is not a list of them is invalid_data', async () => {
    const fixture = useFixture()
    mkdirSync(join(fixture.data, 'push'))
    writeFileSync(join(fixture.data, 'push/iara.json'), '[{"endpoint": 1}]')

    expect((await fixture.run(pushSubscriptions('iara'))).output).toMatchObject(
      { error: { code: 'invalid_data' } },
    )
  })

  test('a missing Pessoa is not_found', async () => {
    const fixture = useFixture()
    const outcomes = [
      await fixture.run(subscribePush('ninguem', phone)),
      await fixture.run(pushSubscriptions('ninguem')),
      await fixture.run(unsubscribePush('ninguem', phone.endpoint)),
      await fixture.run(setPushKinds('ninguem', phone.endpoint, [])),
    ]
    for (const { output } of outcomes)
      expect(output).toMatchObject({ error: { code: 'not_found' } })
  })
})

describe('deviceLabel', () => {
  test.each([
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Chrome no Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari no iPhone',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox no Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge no Windows',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      'Samsung Internet no Android',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'Safari no Mac',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome no Linux',
    ],
    ['curl/8.0', 'Navegador'],
  ])('%s', (agent, label) => {
    expect(deviceLabel(agent)).toBe(label)
  })
})
