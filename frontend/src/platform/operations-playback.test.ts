import { expect, test } from 'vite-plus/test'
import { playbackGate, setHouseholdPlayback, signIn } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import {
  householdRequests,
  pairedDevice,
  playback,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { appFilmPage } from './film-page'
import { playbackHouseholdsPage, playbackToggle } from './operations'

// Reprodução liberada (#2610): a Casa no admin let play gets no source, and
// every client hears it before it shows a play action.

type Fixture = ReturnType<typeof useFixture>

async function adminOf(fixture: Fixture) {
  const as = await asAdmin(fixture)
  return { run: (effect: never) => fixture.run(effect, {}, as) } as never
}

const closeCasa = async (fixture: Fixture) =>
  fixture.ok(
    setHouseholdPlayback({ household: tvCasa, enabled: false }),
    {},
    await asAdmin(fixture, 'closer'),
  )

test('a Casa no admin let play: the resolver refuses, the device hears it, the film page shows no Assistir', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  expect(await (await api('perfis', deviceToken)).json()).toMatchObject({
    playback: true,
  })
  await closeCasa(fixture)

  const refused = await api('resolver', deviceToken, playback)
  expect(refused.status).toBe(403)
  expect(await refused.json()).toEqual({ error: 'playback_off' })
  expect(await (await api('perfis', deviceToken)).json()).toMatchObject({
    playback: false,
  })

  householdRequests(fixture, '127.0.0.1')
  const page = await appFilmPage('tt9000102', tvOwner)
  expect(page).toMatchObject({
    viewer: { playbackOff: true, playbackPosition: undefined },
  })
})

const post = (
  origin = tvOrigin,
  toggle = { household: tvCasa, enabled: false },
) => ({
  headers: new Headers({ origin }),
  toggle,
})

test('Operações: an admin stops a Casa from this site; anyone else is refused', async () => {
  const fixture = useFixture()
  const engine = await adminOf(fixture)
  const admin = { admin: true }

  expect(
    await playbackToggle(post(), { admin: false }, engine, tvOrigin),
  ).toEqual({
    message: 'Só para admin',
    status: 403,
  })
  expect(
    await playbackToggle(
      post('https://other.example'),
      admin,
      engine,
      tvOrigin,
    ),
  ).toMatchObject({ status: 403 })
  expect(await playbackToggle(post(), null, engine, tvOrigin)).toEqual({
    to: '/entrar',
  })
  expect(await fixture.ok(playbackGate(tvCasa))).toBe('open')

  expect(await playbackToggle(post(), admin, engine, tvOrigin)).toEqual({
    to: '/operacoes?feito=bloqueada#reproducao',
  })
  expect(await fixture.ok(playbackGate(tvCasa))).toBe('off')
  expect(await playbackHouseholdsPage(engine)).toEqual([
    {
      household: tvCasa,
      name: 'Casa do Bruno',
      members: 3,
      enabledOn: null,
      platformKeyOn: null,
      keyRequestedOn: null,
      platformOpens: [],
    },
  ])
})

test('Operações: the list is for an admin only', async () => {
  const fixture = useFixture()
  const signed = await fixture.ok(
    signIn({ sub: 'someone', email: 'someone@example.org', name: 'Alguém' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const as = { account: signed.account, owner: signed.login.person }
  const engine = { run: (effect: never) => fixture.run(effect, {}, as) }
  expect(await playbackHouseholdsPage(engine as never)).toBeNull()
})
