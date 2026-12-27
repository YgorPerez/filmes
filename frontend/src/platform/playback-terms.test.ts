import { expect, test } from 'vite-plus/test'
import {
  PLAYBACK_TERMS,
  createHousehold,
  setHouseholdPlayback,
  signIn,
} from '@filmes/engine'
import { appFilmPage } from './film-page'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { asAdmin, signUp } from '../../../packages/engine/test/data/accounts.ts'
import {
  direct,
  householdRequests,
  pairedDevice,
  personalPlayback,
  playback,
  sources,
  tvCasa,
  tvOwner,
} from '../../test/finder'

// Termos de reprodução (#2611): the resolver gives no source until who plays
// accepted them, and the same address records the acceptance.

const accept = (person: string, version: number = PLAYBACK_TERMS.version) => ({
  household: tvCasa,
  person,
  version,
})

test('her own browser: the resolver refuses until her Conta accepts, then the same play resolves', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana-sub', 'Ana Paula')
  const { household } = await fixture.ok(
    createHousehold({ name: 'Casa da Ana' }),
    {},
    ana.as,
  )
  await fixture.ok(
    setHouseholdPlayback({ household, enabled: true }),
    {},
    await asAdmin(fixture),
  )
  const film = { household, film: direct.film }
  const { post } = personalPlayback(fixture, film)
  sources({ ...direct, household })
  const owner = { ...tvOwner, person: ana.person, name: 'Ana Paula' }
  const resolve = () => post('resolver', { attendees: [ana.person] }, {}, owner)

  const refused = await resolve()
  expect(refused.status).toBe(403)
  expect(await refused.json()).toEqual({ error: 'playback_terms' })
  householdRequests(fixture, '127.0.0.1')
  // Her title's page asks before it sends the film to a TV (#4023).
  const page = await appFilmPage('tt9000102', owner)
  expect(page).toMatchObject({ viewer: { playbackTerms: true } })

  const old = await post(
    'termos-reproducao',
    { ...accept(ana.person, 0), household },
    {},
    owner,
  )
  expect(old.status).toBe(403)
  // Only for herself.
  expect(
    (
      await post(
        'termos-reproducao',
        { ...accept('bruno'), household },
        {},
        owner,
      )
    ).status,
  ).not.toBe(200)
  const accepted = await post(
    'termos-reproducao',
    { ...accept(ana.person), household },
    {},
    owner,
  )
  expect(await accepted.json()).toEqual({
    person: ana.person,
    version: PLAYBACK_TERMS.version,
    on: '2026-11-20',
  })
  expect(await (await resolve()).json()).toMatchObject({ url: direct.url })
  const after = await appFilmPage('tt9000102', owner)
  expect(after).not.toHaveProperty('viewer.playbackTerms')
})

test('a paired device: perfis lists who has to accept, the resolver refuses, and the profile accepts there', async () => {
  const fixture = useFixture()
  // Vera, a Dono of before sign-up, keeps the fixture's Pessoas: her Conta
  // answers for the profiles with no Conta of their own.
  await fixture.ok(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: 'Vera' }),
  )
  const { api, deviceToken } = await pairedDevice(fixture)
  sources(direct)

  expect(await (await api('perfis', deviceToken)).json()).toMatchObject({
    playback: true,
    playbackTerms: {
      version: PLAYBACK_TERMS.version,
      title: PLAYBACK_TERMS.title,
      text: PLAYBACK_TERMS.text,
      pending: ['bruno', 'iara', 'teo'],
    },
  })
  const refused = await api('resolver', deviceToken, playback)
  expect(refused.status).toBe(403)
  expect(await refused.json()).toEqual({ error: 'playback_terms' })

  const accepted = await api('termos-reproducao', deviceToken, accept('bruno'))
  expect(accepted.status).toBe(200)
  expect(await (await api('perfis', deviceToken)).json()).not.toHaveProperty(
    'playbackTerms',
  )
  expect(await (await api('resolver', deviceToken, playback)).json()).toEqual({
    url: direct.url,
    next: 1,
  })
})
