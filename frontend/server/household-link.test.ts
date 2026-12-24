import {
  addHouseholdMember,
  pairSignedIn,
  readHouseholdLink,
  removeHouseholdMember,
  setHouseholdLogin,
  setProfilePin,
  signInHousehold,
  type Engine,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { tvCasa, tvOwner, tvPairingSetup } from '../test/finder'

// The Link da Casa on the TV (#3206): its QR only for a Dono's own profile,
// unlocked there and confirmed by that Dono on their own Conta, minutes ago.

const PASSWORD = 'uma senha da fixture'
const HIDDEN = /uma senha|entrar-na-casa/

type Answer = { path: string; until: string; proof: string }

async function television(
  fixture: ReturnType<typeof useFixture>,
  target = true,
) {
  const setup = tvPairingSetup(fixture)
  const { engine, api, approve, approveSelf } = setup
  const as = { owner: 'bruno' }
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', PASSWORD), as)
  await engine.run(setProfilePin('bruno', '0123'), as)
  const access = await engine.run(signInHousehold('sala-bruno', PASSWORD))
  if (access.exitCode !== 0) throw new Error('no access')
  const paired = await engine.run(pairSignedIn(access.output, target))
  if (paired.exitCode !== 0) throw new Error('no TV')
  const { deviceToken, id } = paired.output
  const { unlock } = (await (
    await api('desbloquear', deviceToken, { person: 'bruno', pin: '0123' })
  ).json()) as { unlock: string }
  const locked = (body: object) => api('administrar', deviceToken, body)
  const send = (body: object) =>
    api('administrar', deviceToken + '.' + unlock, body)
  const start = async (personal?: string) =>
    (await (await send({ action: 'start', personal })).json()) as {
      code: string
      proof: string
    }
  const share = (proof: string, person = 'bruno', post = send) =>
    post({ action: 'compartilhar', proof, person })
  /** Bruno's own approval, on the site. */
  const confirmed = async () => {
    const { code, proof } = await start('bruno')
    const done = await approve(code, id, tvOwner, undefined, 'bruno')
    expect(done.status).toBe(303)
    return proof
  }
  return { ...setup, id, send, locked, start, share, confirmed, approveSelf }
}

const denied = async (answer: Response) => {
  expect(answer.status).toBe(403)
  expect(await answer.text()).not.toMatch(HIDDEN)
}

test('the TV shows the link to the Dono who confirmed on their own Conta, and each proof works once', async () => {
  const { engine, share, confirmed } = await television(useFixture())
  const proof = await confirmed()
  const answer = await share(proof)
  expect(answer.status).toBe(200)
  expect(answer.headers.get('cache-control')).toContain('no-store')
  const shown = (await answer.json()) as Answer
  expect(shown).toEqual({
    path: expect.stringMatching(/^\/entrar-na-casa#[\w-]{43}$/),
    until: '27 nov 2026',
    proof: expect.any(String),
  })
  const read = await engine.run(readHouseholdLink(shown.path.split('#')[1]!))
  expect(read.output).toMatchObject({ household: tvCasa })
  await denied(await share(proof))
  expect(await (await share(shown.proof)).json()).toMatchObject({
    path: shown.path,
  })
})

test('no other proof opens it: the Casa’s code, the phone’s own approval, a locked or another profile, another kind of device', async () => {
  const { id, start, approve, approveSelf, engine, share, locked, confirmed } =
    await television(useFixture())
  const casa = await start()
  expect((await approve(casa.code, id)).status).toBe(303)
  await denied(await share(casa.proof))

  const unconfirmed = await start('bruno')
  await denied(await share(unconfirmed.proof))
  const self = { device: id, proof: unconfirmed.proof }
  expect((await approveSelf(engine, tvOwner, self)).status).toBe(200)
  await denied(await share(unconfirmed.proof))

  await denied(await share(await confirmed(), 'iara'))
  await denied(await share(await confirmed(), 'bruno', locked))

  const phone = await television(useFixture(), false)
  await denied(await phone.share(await phone.confirmed()))
})

test('a Dono who left the Casa, or whose approval is over, sees nothing', async () => {
  const { engine, share, confirmed, expire } = await television(useFixture())
  const old = await confirmed()
  expire()
  await denied(await share(old))
  const vera = { person: 'vera', name: 'Vera', email: 'vera@example.org' }
  await engine.run(signedUp({ ...vera, sub: 'vera' }))
  const proof = await confirmed()
  await engine.run(addHouseholdMember({ household: tvCasa, person: 'vera' }), {
    owner: 'bruno',
  })
  const left = await engine.run(
    removeHouseholdMember({ household: tvCasa, person: 'bruno' }),
    { owner: 'vera' },
  )
  expect(left.exitCode).toBe(0)
  await denied(await share(proof))
})

test('leaving the page while the link is made answers without it', async () => {
  const { engine, share, confirmed, send } = await television(useFixture())
  const proof = await confirmed()
  const { run } = engine
  let left = false
  const slow: Engine['run'] = async (effect, options) => {
    const done = await run(effect, options)
    if (
      !left &&
      done.exitCode === 0 &&
      JSON.stringify(done.output ?? null).includes('"token"')
    ) {
      left = true
      await send({ action: 'start', personal: 'bruno' })
    }
    return done
  }
  Object.assign(engine, { run: slow })
  await denied(await share(proof))
  expect(left).toBe(true)
})
