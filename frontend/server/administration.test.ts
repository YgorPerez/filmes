import { onAccessChange, onNewcomer } from './access-changes'
import { expect, test, vi, onTestFinished } from 'vite-plus/test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import {
  addHouseholdMember,
  revokeTv,
  signInHousehold,
  setHouseholdLogin,
  setHouseholdPlatformKey,
  setPlatformKey,
} from '@filmes/engine'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../packages/engine/test/data/accounts.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import type { AdminPage } from '@filmes/finder/administration'
import {
  approvedDevice,
  administrationDevices,
  withRecordings,
  rejoin,
  saveDebrid,
  pausePassword,
  credentials as adminCredentials,
  tvCasa,
  tvOwner,
  tvPairingSetup,
} from '../test/finder'

/** Premiumize's account endpoint takes any key (#2134); `others` answer for
 * themselves, and the rest of the network goes on as it was. */
function premiumizeAccount(others: Record<string, () => Response> = {}) {
  const real = globalThis.fetch
  vi.stubGlobal(
    'fetch',
    (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input)
      const other = others[url.href]
      if (other) return Promise.resolve(other())
      if (url.href !== 'https://www.premiumize.me/api/account/info')
        return real(input, init)
      return Promise.resolve(
        Response.json({
          status: 'success',
          customer_id: '424242',
          premium_until: 1803081600,
        }),
      )
    },
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

test('Casa administration refuses a transferred account even while its former person remains a Dono', async () => {
  const fixture = useFixture()
  const { engine, post } = await approvedDevice({
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: fixture.usersDb,
    },
  })
  const { identifier, password } = adminCredentials
  const old = 'senha anterior da fixture'
  expect(
    (
      await engine.run(setHouseholdLogin(tvCasa, identifier, old), {
        owner: 'bruno',
      })
    ).exitCode,
  ).toBe(0)
  const resume = await pausePassword(() =>
    post({ action: 'login', identifier, password }),
  )
  // The account transfer commits before the old Dono document is updated.
  const db = new DatabaseSync(fixture.usersDb)
  try {
    db.exec(`BEGIN IMMEDIATE;
      UPDATE accounts SET person='teo' WHERE person='bruno';
      UPDATE person_access SET role='keeper' WHERE person='bruno' AND role='self';
      INSERT INTO person_access SELECT 'teo', id, 'self' FROM accounts WHERE google_sub='bruno'
        ON CONFLICT(person, account) DO UPDATE SET role='self';
      COMMIT`)
    expect(
      db.prepare("SELECT person FROM accounts WHERE google_sub='bruno'").get(),
    ).toMatchObject({ person: 'teo' })
  } finally {
    db.close()
  }
  const result = await resume()
  expect.soft(result.status).toBe(403)
  expect
    .soft((await engine.run(signInHousehold(identifier, password))).exitCode)
    .not.toBe(0)
  expect((await engine.run(signInHousehold(identifier, old))).exitCode).toBe(0)
})

test('Casa administration withholds data and proof after revocation during the service read', async () => {
  const fixture = useFixture()
  const pending = Promise.withResolvers<void>()
  const release = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', () => {
    pending.resolve()
    return release.promise
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const { engine, post, tv } = await approvedDevice({
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_TMDB_CHAVE: 'fixture',
      FILMES_GRAVACOES: undefined,
    },
  })
  const page = post({ action: 'open' })
  await pending.promise
  const revoked = await engine.run(revokeTv(tvCasa, tv.id), { owner: 'bruno' })
  release.resolve(Response.json({ results: [] }))
  expect(revoked.exitCode).toBe(0)
  const result = await page
  expect(result.status).toBe(403)
  expect(await result.json()).toEqual({})
})

test('Casa administration requires a separate personal approval for this device and consumes each proof once', async () => {
  const { engine, api, pair, approve, expire } = tvPairingSetup(useFixture())
  const tv = await pair()
  const other = await pair()
  const send = (proof: string, action = 'open', token = tv.deviceToken) =>
    api('administrar', token, { proof, action })
  expect((await send(tv.deviceToken)).status).toBe(403)
  const start = async () => {
    const result = await api('administrar', tv.deviceToken, { action: 'start' })
    expect(result.status).toBe(200)
    return (await result.json()) as { code: string; proof: string }
  }
  const first = await start()
  expect((await send(first.proof)).status).toBe(403)
  expect(
    (
      await api('administrar', tv.deviceToken, {
        proof: first.proof,
        action: 'tirar',
        person: 'iara',
      })
    ).status,
  ).toBe(403)
  expect((await approve(first.code, other.id)).status).toBe(403)
  expect((await approve(first.code, tv.id, null)).status).toBe(403)
  expect(
    (await approve(first.code, tv.id, { ...tvOwner, person: 'vera' })).status,
  ).toBe(403)
  expect(
    (await approve(first.code, tv.id, tvOwner, tv.deviceToken)).status,
  ).toBe(403)
  expect((await approve(first.code, tv.id)).status).toBe(403)
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  expect((await approve(first.code, tv.id)).status).toBe(303)
  expect((await approve(first.code, tv.id)).status).toBe(403)
  expect((await send(first.proof, 'open', other.deviceToken)).status).toBe(403)
  const opened = await send(first.proof)
  expect(opened.status).toBe(200)
  const { proof } = (await opened.json()) as { proof: string }
  expect((await send(first.proof)).status).toBe(403)
  expect((await send(proof, 'exit')).status).toBe(200)
  expect((await send(proof)).status).toBe(403)
  const second = await start()
  await approve(second.code, tv.id)
  expire()
  expect((await send(second.proof)).status).toBe(403)
})

test('another approved device reopens the same Casa after changes, even after a refused last-owner removal', async () => {
  const { engine, api, pair, approve } = tvPairingSetup(
    withRecordings(useFixture()),
  )
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  const outsider = {
    ...tvOwner,
    person: 'vera',
    name: 'Vera',
    email: 'vera@example.org',
  }
  expect(
    (await engine.run(signedUp({ ...outsider, sub: 'vera' }))).exitCode,
  ).toBe(0)
  const tv = await pair()
  const phone = await pair()
  const spare = await pair()
  async function authorize(device: typeof tv) {
    const send = (body: object) => api('administrar', device.deviceToken, body)
    const start = (await (await send({ action: 'start' })).json()) as {
      code: string
      proof: string
    }
    expect(start).toMatchObject({
      path: '/casas/casa-do-bruno#tvs',
      household: 'casa-do-bruno',
    })
    expect((await approve(start.code, device.id, outsider)).status).toBe(403)
    expect(
      (await send({ action: 'tirar', person: 'iara', proof: start.proof }))
        .status,
    ).toBe(403)
    expect((await approve(start.code, device.id)).status).toBe(303)
    let proof = start.proof
    return async (body: object, saved = true) => {
      const result = await send({ ...body, proof })
      expect(result.status).toBe(200)
      const page = (await result.json()) as AdminPage & { proof: string }
      expect(page.saved).toBe(saved)
      proof = page.proof
      return page
    }
  }
  const change = await authorize(tv)
  await change({ action: 'tirar', person: 'bruno' }, false)
  await change({ action: 'tirar', person: 'iara' })
  await change({ action: 'servicos', services: ['8'] })
  await change({ action: 'disconnect', device: spare.id })
  const reopen = await authorize(phone)
  const page = await reopen({ action: 'open' })
  expect(page.members).toContainEqual(
    expect.objectContaining({ person: 'bruno', owner: true }),
  )
  expect(page.others).toContainEqual(
    expect.objectContaining({ person: 'iara' }),
  )
  expect(page.chosen).toEqual([8])
  expect(page.devices).not.toContain(spare.id)
})

test('Casa administration writes as the approving member, with no profile or account authority', async () => {
  premiumizeAccount()
  const device = await approvedDevice(withRecordings(useFixture()))
  const { api, pair, expire, tv, send: post } = device
  const other = await pair()
  const remove = { action: 'tirar', person: 'iara' }
  let proof = device.proof
  async function change(body: object) {
    const result = await post({ ...body, proof })
    expect(result.status).toBe(200)
    const data = (await result.json()) as { proof: string; saved: boolean }
    proof = data.proof
    expect(data.saved).toBe(true)
    return data
  }
  const page = await change({ action: 'open' })
  expect(page).toMatchObject({
    name: 'Casa do Bruno',
    members: expect.arrayContaining([
      expect.objectContaining({ person: 'iara' }),
    ]),
  })
  expect(
    (await post({ action: 'pin', proof, person: 'iara', pin: '1234' })).status,
  ).toBe(403)
  expect((await post({ action: 'excluir', proof })).status).toBe(403)
  const previous = proof
  await change(remove)
  expect((await post({ ...remove, proof: previous })).status).toBe(403)
  expect(await (await api('perfis', tv.deviceToken)).json()).not.toMatchObject({
    profiles: expect.arrayContaining([
      expect.objectContaining({ person: 'iara' }),
    ]),
  })
  let told = 0
  onNewcomer(() => told++)
  await change({ action: 'por', person: 'iara' })
  expect(told).toBe(1)
  await change({ action: 'disconnect', device: other.id })
  expect((await api('perfis', other.deviceToken)).status).toBe(401)
  await change({ action: 'servicos', services: ['8'] })
  const film = 'tt9000101'
  expect(
    await change({ action: 'colecao-por', film, format: 'arquivo' }),
  ).toMatchObject({ collection: [{ film, format: 'file' }], wanted: [] })
  expect(await change({ action: 'lista-por', film })).toMatchObject({
    wanted: [{ film, addedByName: 'Bruno' }],
  })
  await change({ action: 'colecao-tirar', film })
  expect(await change({ action: 'lista-tirar', film })).toMatchObject({
    collection: [],
    wanted: [],
  })
  const debrid = await change({
    action: 'debrid',
    service: 'premiumize',
    key: 'fixture-only-key',
  })
  expect(JSON.stringify(debrid)).not.toContain('fixture-only-key')
  await change({ action: 'login', ...adminCredentials })
  const shared = (await (
    await api('entrar', undefined, adminCredentials)
  ).json()) as { deviceToken: string }
  expect(
    (await api('administrar', shared.deviceToken, { ...remove, proof })).status,
  ).toBe(403)
  expire()
  expect((await post({ ...remove, proof })).status).toBe(403)
})

test.each(['disconnect', 'login'])(
  'Casa administration ends successfully after own %s, and the live connections are told',
  async (action) => {
    const told: string[] = []
    onAccessChange((household) => told.push(household))
    const { tv, post, api } = await approvedDevice(
      useFixture(),
      action === 'login',
    )
    const response = await post({
      action,
      device: tv.id,
      ...adminCredentials,
      password: 'nova senha da fixture',
    })
    expect(await response.json()).toEqual({ saved: true, signedOut: true })
    expect(told).toEqual([tvCasa])
    expect((await api('perfis', tv.deviceToken)).status).toBe(401)
    expect((await post({ action: 'open' })).status).toBe(403)
  },
)

test('Casa administration cannot resume after the approving member rejoins', async () => {
  const { engine, post } = await approvedDevice(useFixture())
  expect((await rejoin(engine)).exitCode).toBe(0)
  expect((await post({ action: 'renomear', name: 'Outra Casa' })).status).toBe(
    403,
  )
})

test.each(['device', 'membership'])(
  'Casa administration rejects %s revocation during password derivation before writing',
  async (kind) => {
    const { engine, post, tv } = await approvedDevice(useFixture())
    const resume = await pausePassword(() =>
      post({ action: 'login', ...adminCredentials }),
    )
    const revoked =
      kind === 'membership'
        ? await rejoin(engine)
        : await engine.run(revokeTv(tvCasa, tv.id), { owner: 'bruno' })
    expect(revoked.exitCode).toBe(0)
    expect((await resume()).status).toBe(403)
    const { identifier, password } = adminCredentials
    const login = await engine.run(signInHousehold(identifier, password))
    expect(login.exitCode).not.toBe(0)
  },
)

test('phone approval binds the verified owner to a live personal challenge and its private proof', async () => {
  const {
    engine,
    pair,
    api,
    approveSelf,
    expire,
    approve: confirm,
  } = tvPairingSetup(useFixture())
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  const phone = await pair()
  const start = async (personal?: string) => {
    const answer = await api('administrar', phone.deviceToken, {
      action: 'start',
      personal,
    })
    return {
      device: phone.id,
      ...((await answer.json()) as { proof: string; code: string }),
    }
  }
  const approve = async (body: object) =>
    (await approveSelf(engine, tvOwner, body)).status
  expect(await approve(await start())).toBe(403)
  expect(await approve(await start('iara'))).toBe(403)
  const own = await start('bruno')
  expect(await approve({ ...own, proof: 'wrong' })).toBe(403)
  expect(await approve(own)).toBe(200)
  expect(await approve(own)).toBe(403)
  const setPin = () =>
    api('administrar', phone.deviceToken, {
      action: 'pin',
      person: 'bruno',
      proof: own.proof,
      pin: '0456',
    })
  expect((await setPin()).status).toBe(403)
  expect(
    (await confirm(own.code, phone.id, tvOwner, undefined, 'bruno')).status,
  ).toBe(303)
  expect(await (await setPin()).json()).toMatchObject({
    saved: true,
    pin: true,
  })
  expect(
    (
      await api('desbloquear', phone.deviceToken, {
        person: 'bruno',
        pin: '0456',
      })
    ).status,
  ).toBe(200)
  const expired = await start('bruno')
  expire()
  expect(await approve(expired)).toBe(403)
})

test('Conta visibility requires the requested self, scope and installation, even with an unlocked profile', async () => {
  const { tv, phone, api, send, start, confirm, approve, expire } =
    await administrationDevices(useFixture())
  const publish = { action: 'public', value: true, person: 'bruno' }
  const casa = await start()
  expect((await confirm(casa.code)).status).toBe(403)
  expect((await approve(casa.code, tv.id)).status).toBe(303)
  expect((await send({ ...publish, proof: casa.proof })).status).toBe(403)
  const kept = await start('iara')
  expect((await confirm(kept.code, 'iara')).status).toBe(403)
  const { code, proof } = await start('bruno')
  expect(code).toMatch(/^EU-/)
  expect((await approve(code, tv.id)).status).toBe(403)
  expect((await send({ ...publish, proof })).status).toBe(403)
  expect((await confirm(code)).status).toBe(303)
  expect((await confirm(code)).status).toBe(403)
  expect(
    (await api('administrar', phone.deviceToken, { ...publish, proof })).status,
  ).toBe(403)
  for (const action of [
    { action: 'tirar', person: 'iara' },
    { action: 'pin', person: 'bruno' },
    { ...publish, person: 'iara' },
    { ...publish, value: 'false' },
  ])
    expect((await send({ ...action, proof })).status).toBe(403)
  const page = (await (await send({ ...publish, proof })).json()) as {
    proof: string
  }
  expect(page).toMatchObject({ public: true, person: 'bruno', saved: true })
  expect(page).not.toHaveProperty('members')
  expect((await send({ ...publish, proof })).status).toBe(403)
  const hidden = (await (
    await send({
      action: 'history',
      person: 'bruno',
      value: false,
      proof: page.proof,
    })
  ).json()) as { proof: string }
  expect(hidden).toMatchObject({ showHistory: false, saved: true })
  expect((await send({ action: 'exit', proof: hidden.proof })).status).toBe(200)
  expect((await send({ ...publish, proof: hidden.proof })).status).toBe(403)
  const next = await start('bruno')
  await confirm(next.code)
  expire()
  expect((await send({ ...publish, proof: next.proof })).status).toBe(403)
})

test('readmission cannot revive a personal grant or change the stored visibility', async () => {
  const { engine, start, confirm, send } =
    await administrationDevices(useFixture())
  async function open() {
    const { code, proof } = await start('bruno')
    expect((await confirm(code)).status).toBe(303)
    return (await send({ action: 'open', proof })).json() as Promise<{
      proof: string
      public: boolean
    }>
  }
  const first = await open()
  expect((await rejoin(engine)).exitCode).toBe(0)
  const change = { action: 'public', person: 'bruno', value: !first.public }
  expect((await send({ ...change, proof: first.proof })).status).toBe(403)
  expect((await open()).public).toBe(first.public)
})

test('an unrelated member cannot confirm the PIN of a Pessoa without a Conta', async () => {
  const { api, approve, pair, engine } = tvPairingSetup(useFixture())
  const tv = await pair()
  const member = {
    ...tvOwner,
    name: 'Luz',
    email: 'luz@example.org',
    person: 'luz',
  }
  expect((await engine.run(signedUp({ ...member, sub: 'luz' }))).exitCode).toBe(
    0,
  )
  expect(
    (
      await engine.run(
        addHouseholdMember({ household: tvCasa, person: 'luz' }),
        { owner: 'bruno' },
      )
    ).exitCode,
  ).toBe(0)
  const challenge = (await (
    await api('administrar', tv.deviceToken, {
      action: 'start',
      personal: 'iara',
    })
  ).json()) as { code: string }
  expect(
    (await approve(challenge.code, tv.id, member, undefined, 'iara', true))
      .status,
  ).toBe(403)
})

test('only the keeper can confirm a PIN-only grant for a Pessoa without a Conta', async () => {
  const { start, send, tv, api, approve, expire } =
    await administrationDevices(useFixture())
  const change = { action: 'pin', person: 'iara', pin: '2758' }
  const unlock = () => api('desbloquear', tv.deviceToken, change)
  const challenge = await start('iara')
  const allow = (code: string) =>
    approve(code, tv.id, tvOwner, undefined, 'iara', true)
  expect((await send({ ...change, proof: challenge.proof })).status).toBe(403)
  expect((await allow(challenge.code)).status).toBe(303)
  const opened = (await (
    await send({ action: 'open', proof: challenge.proof })
  ).json()) as { proof: string }
  expect(opened).toMatchObject({ person: 'iara', keeper: 'bruno', pin: false })
  expect(opened).not.toHaveProperty('playback')
  expect(
    (
      await send({
        action: 'public',
        person: 'iara',
        value: true,
        proof: opened.proof,
      })
    ).status,
  ).toBe(403)
  expect(
    (await send({ ...change, person: 'bruno', proof: opened.proof })).status,
  ).toBe(403)
  expect(
    await (await send({ ...change, proof: opened.proof })).json(),
  ).toMatchObject({ saved: true, pin: true })
  expect((await unlock()).status).toBe(200)
  for (const cancel of [true, false]) {
    const pending = await start('iara')
    expect((await allow(pending.code)).status).toBe(303)
    if (cancel) await send({ action: 'exit', proof: pending.proof })
    else expire()
    expect(
      (await send({ ...change, pin: null, proof: pending.proof })).status,
    ).toBe(403)
    expect((await unlock()).status).toBe(200)
  }
})

test('Perfil on the device saves her playback preferences and PIN, and only hers (#1952)', async () => {
  const { start, confirm, send } = await administrationDevices(useFixture())
  const { code, proof } = await start('bruno')
  expect((await confirm(code)).status).toBe(303)
  const opened = (await (await send({ action: 'open', proof })).json()) as {
    proof: string
    pin: boolean
    playback: Record<string, unknown>
  }
  // Bruno's profile already asks for a PIN in this fixture.
  expect(opened).toMatchObject({ pin: true, playback: { autoplay: true } })
  const profile = { ...opened.playback, subtitleStyle: 'yellow' }
  expect(
    (await send({ action: 'playback', person: 'iara', profile, proof })).status,
  ).toBe(403)
  const saved = (await (
    await send({
      action: 'playback',
      person: 'bruno',
      profile,
      proof: opened.proof,
    })
  ).json()) as { proof: string }
  expect(saved).toMatchObject({
    saved: true,
    playback: { subtitleStyle: 'yellow' },
  })
  const refused = (await (
    await send({
      action: 'pin',
      person: 'bruno',
      pin: '12',
      proof: saved.proof,
    })
  ).json()) as { proof: string }
  expect(refused).toMatchObject({ saved: false, pin: true })
  const removed = (await (
    await send({
      action: 'pin',
      person: 'bruno',
      pin: null,
      proof: refused.proof,
    })
  ).json()) as { proof: string }
  expect(removed).toMatchObject({ saved: true, pin: false })
  const locked = await send({
    action: 'pin',
    person: 'bruno',
    pin: '1234',
    proof: removed.proof,
  })
  expect(await locked.json()).toMatchObject({ saved: true, pin: true })
})

test('Perfil on the device chooses her Avatar from the gallery, and only one it lists (#1951)', async () => {
  const { start, confirm, send } = await administrationDevices(useFixture())
  const { code, proof } = await start('bruno')
  expect((await confirm(code)).status).toBe(303)
  const opened = (await (await send({ action: 'open', proof })).json()) as {
    proof: string
  }
  expect(opened).not.toHaveProperty('avatar')
  const odd = await send({
    action: 'avatar',
    person: 'bruno',
    avatar: 'segredo',
    proof: opened.proof,
  })
  // An id the gallery lacks ends the grant, as any malformed change.
  expect(odd.status).not.toBe(200)
  const second = await start('bruno')
  expect((await confirm(second.code)).status).toBe(303)
  const reopened = (await (
    await send({ action: 'open', proof: second.proof })
  ).json()) as { proof: string }
  const chosen = (await (
    await send({
      action: 'avatar',
      person: 'bruno',
      avatar: 'anime/amber',
      proof: reopened.proof,
    })
  ).json()) as { proof: string }
  expect(chosen).toMatchObject({ saved: true, avatar: 'anime/amber' })
  const cleared = await send({
    action: 'avatar',
    person: 'bruno',
    avatar: null,
    proof: chosen.proof,
  })
  const page = await cleared.json()
  expect(page).toMatchObject({ saved: true })
  expect(page).not.toHaveProperty('avatar')
})

test('Casa administration never changes a playback profile or PIN (#1952)', async () => {
  const { start, approve, send, tv } = await administrationDevices(useFixture())
  const casa = await start()
  expect((await approve(casa.code, tv.id)).status).toBe(303)
  const opened = (await (
    await send({ action: 'open', proof: casa.proof })
  ).json()) as { proof: string }
  for (const action of [
    { action: 'playback', person: 'bruno', profile: {} },
    { action: 'pin', person: 'bruno', pin: '1234' },
    { action: 'avatar', person: 'bruno', avatar: 'fox' },
  ])
    expect((await send({ ...action, proof: opened.proof })).status).toBe(403)
})

test('Casa administration shows whether the Acesso compartilhado is on, never its password (#2135)', async () => {
  const device = await approvedDevice(useFixture())
  let proof = device.proof
  const open = async () => {
    const result = await device.send({ action: 'open', proof })
    expect(result.status).toBe(200)
    const page = (await result.json()) as { proof: string; access?: unknown }
    proof = page.proof
    return page
  }
  expect((await open()).access).toBeNull()
  const { identifier, password } = adminCredentials
  const login = setHouseholdLogin(tvCasa, identifier, password)
  const saved = await device.engine.run(login, { owner: 'bruno' })
  expect(saved.exitCode).toBe(0)
  const page = await open()
  expect(page.access).toEqual({ identifier, configuredOn: '20 nov 2026' })
  expect(JSON.stringify(page)).not.toContain(password)
})

/** The live status the TV asks after the page (#2132): it writes nothing,
 * so the proof it answers with is the one it got, and that proof still
 * opens the page. */
async function liveStatus(
  device: Awaited<ReturnType<typeof approvedDevice>>,
  proof: string,
) {
  const asked = await device.send({ action: 'status', proof })
  expect(asked.status).toBe(200)
  const answer = (await asked.json()) as { status: unknown; proof: string }
  expect(answer.proof).toBe(proof)
  expect((await device.send({ action: 'open', proof })).status).toBe(200)
  return answer.status
}

test('Casa administration shows the live status of the OpenSubtitles account it links (#2132)', async () => {
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'fake-subdl')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  const real = globalThis.fetch
  const legendas = new URL(
    '../../tests/fixture/gravacoes/legendas/',
    import.meta.url,
  )
  vi.stubGlobal(
    'fetch',
    (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input)
      if (url.host !== 'api.opensubtitles.com') return real(input, init)
      const name = url.pathname.endsWith('/login')
        ? 'opensubtitles-com-login.json'
        : 'opensubtitles-com-user-info.json'
      return Promise.resolve(
        new Response(readFileSync(new URL(name, legendas))),
      )
    },
  )
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  const device = await approvedDevice(withRecordings(useFixture()))
  const linked = (await (
    await device.send({
      action: 'opensubtitles',
      username: 'casa-do-bruno',
      password: 'fake-password',
      proof: device.proof,
    })
  ).json()) as { saved: boolean; proof: string; status?: unknown }
  expect(linked.saved).toBe(true)
  expect(linked).toMatchObject({ openSubtitles: true })
  // The page never waits on a service: the TV asks the status after it.
  expect(linked.status).toBeUndefined()
  expect(await liveStatus(device, linked.proof)).toEqual({
    subtitleProviders: {
      v3: 'unknown',
      openSubtitles: 'unknown',
      anonymousSpent: false,
      subdl: 'unknown',
      subsource: 'missing',
    },
    opensubtitles: {
      state: 'active',
      detail: {
        level: 'Sub leecher',
        remaining: 17,
        allowed: 20,
      },
    },
  })
})

test('Casa administration checks a debrid key with its service and shows its status (#2134)', async () => {
  premiumizeAccount()
  const device = await approvedDevice(withRecordings(useFixture()))
  const saved = (await (
    await device.send({
      action: 'debrid',
      service: 'premiumize',
      key: 'fixture-only-key',
      proof: device.proof,
    })
  ).json()) as { saved: boolean; proof: string; status?: unknown }
  expect(saved.saved).toBe(true)
  expect(saved.status).toBeUndefined()
  const status = {
    state: 'active',
    detail: { service: 'premiumize', premiumUntil: '2027-02-20' },
  }
  expect(await liveStatus(device, saved.proof)).toMatchObject({
    debrid: status,
    debridKeys: [{ service: 'premiumize', status }],
  })
})

test('an installed app sees the first of the Casa’s keys, and removes the one it sees (#3447)', async () => {
  premiumizeAccount()
  const fixture = useFixture()
  const device = await approvedDevice(withRecordings(fixture))
  await saveDebrid(device.engine, 'premiumize', 'first-fixture-key')
  await saveDebrid(device.engine, 'real-debrid', 'second-fixture-key')
  const home = () =>
    device.send({ action: 'home' }).then((answer) => answer.json())
  expect(await home()).toMatchObject({ technical: { debrid: 'premiumize' } })
  const opened = await device.send({
    action: 'debrid-remover',
    proof: device.proof,
  })
  expect(await opened.json()).toMatchObject({
    saved: true,
    service: 'real-debrid',
  })
  expect(await home()).toMatchObject({ technical: { debrid: 'real-debrid' } })
})

test('the app lists, orders and removes the Casa’s debrid keys, and none of them comes back (#3449)', async () => {
  premiumizeAccount({
    'https://api.real-debrid.com/rest/1.0/user': () =>
      new Response(null, { status: 401 }),
  })
  const device = await approvedDevice(withRecordings(useFixture()))
  await saveDebrid(device.engine, 'real-debrid', 'first-fixture-key')
  let proof = device.proof
  async function change(body: object) {
    const answer = await device.send({ ...body, proof })
    expect(answer.status).toBe(200)
    const text = await answer.text()
    expect(text).not.toMatch(/fixture-key/)
    const page = JSON.parse(text) as AdminPage & { proof: string }
    proof = page.proof
    return page
  }
  const real = { service: 'real-debrid', plays: true }
  const premiumize = { service: 'premiumize', plays: false }
  const added = await change({
    action: 'debrid',
    service: 'premiumize',
    key: 'second-fixture-key',
  })
  expect(added).toMatchObject({ saved: true, debridKeys: [real, premiumize] })
  expect(added.debridKeys?.[0]?.configuredOn).toMatch(/^\d{4}-\d\d-\d\d$/)

  const ordered = await change({
    action: 'debrid-ordem',
    services: ['premiumize', 'real-debrid'],
  })
  expect(ordered).toMatchObject({ saved: true, debridKeys: [premiumize, real] })
  const home = await device.send({ action: 'home' })
  expect(await home.json()).toMatchObject({
    technical: { debridKeys: [premiumize, real] },
  })
  const asked = await device.send({ action: 'status', proof })
  const status = await asked.text()
  // The account's name stays off a shared screen.
  expect(status).not.toMatch(/fixture-key|424242|casa-fixture/)
  expect(JSON.parse(status)).toMatchObject({
    status: {
      debridKeys: [
        {
          service: 'premiumize',
          status: {
            state: 'active',
            detail: { service: 'premiumize', premiumUntil: '2027-02-20' },
          },
        },
        { service: 'real-debrid', status: { state: 'refused' } },
      ],
    },
  })
  const removed = await change({
    action: 'debrid-remover',
    service: 'real-debrid',
  })
  expect(removed).toMatchObject({ saved: true })
  expect(removed.debridKeys).toMatchObject([premiumize])
})

test('the app reads whether the Casa may use the Chave do Finder (#3451)', async () => {
  const fixture = useFixture()
  const as = await asAdmin(fixture)
  const device = await approvedDevice(fixture)
  await device.engine.run(
    setPlatformKey({ service: 'real-debrid', key: 'fake-platform-key' }),
    as,
  )
  let { proof } = device
  const open = async () => {
    const answer = await device.send({ action: 'open', proof })
    const text = await answer.text()
    expect(text).not.toContain('fake-platform-key')
    const page = JSON.parse(text) as AdminPage & { proof: string }
    proof = page.proof
    return page.platformKey
  }
  expect(await open()).toBe(false)
  await device.engine.run(
    setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
    as,
  )
  expect(await open()).toBe(true)
})

test('a debrid order the app sends must name services the Finder knows (#3449)', async () => {
  const device = await approvedDevice(useFixture())
  for (const services of [[], ['outro'], 'torbox', undefined])
    expect(
      (
        await device.send({
          action: 'debrid-ordem',
          services,
          proof: device.proof,
        })
      ).status,
    ).toBe(403)
})

test('Conta ZIP needs personal approval on the paired device and rotates the proof', async () => {
  const { start, confirm, send } = await administrationDevices(useFixture())
  const { proof, code } = await start('bruno')
  const backup = { action: 'backup', person: 'bruno', proof }
  expect((await send(backup)).status).toBe(403)
  expect((await confirm(code)).status).toBe(303)
  expect((await send({ ...backup, person: 'teo' })).status).toBe(403)
  const response = await send(backup)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    person: 'bruno',
    content: expect.stringMatching(/^UEs/),
  })
  expect((await send(backup)).status).toBe(403)
})

test('CSV requires a confirmed personal grant on the same installation', async () => {
  const { tv, phone, api, send, start, confirm, expire } =
    await administrationDevices(useFixture())
  const { code, proof } = await start('bruno')
  const request = { action: 'exportar', person: 'bruno', format: 'imdb', proof }
  expect((await send(request)).status).toBe(403)
  expect((await confirm(code)).status).toBe(303)
  expect((await api('administrar', phone.deviceToken, request)).status).toBe(
    403,
  )
  expect((await send({ ...request, person: 'iara' })).status).toBe(403)
  expect((await api('administrar', tv.deviceToken, request)).status).toBe(403)
  const result = await send(request)
  expect(result.status).toBe(200)
  const csv = (await result.json()) as { proof: string }
  expect(csv).toMatchObject({
    person: 'bruno',
    format: 'imdb',
    content: expect.stringContaining('tt'),
  })
  expect((await send(request)).status).toBe(403)
  expire()
  expect((await send({ ...request, proof: csv.proof })).status).toBe(403)
})
