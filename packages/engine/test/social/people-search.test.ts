// Finding Perfis to follow (#929, map #919): the search by name or handle
// and the suggestions from shared Sessões and Casas pass the Visibilidade,
// so a closed Perfil, a Bloqueio, an Oculto Perfil and a Pessoa without a
// Conta never come out, and no e-mail does.

import { expect, test } from 'vite-plus/test'
import {
  block,
  follow,
  followSuggestions,
  personCreate,
  profileHide,
  recommendSession,
  searchProfiles,
  setProfilePublic,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

const handles = (list: readonly { handle: string }[]) =>
  list.map((p) => p.handle)

test('the search finds public Perfis by name or handle, accents aside, without her own', async () => {
  const fixture = useFixture()
  // The handle comes from the name: 'araujo', 'arantes'.
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Araújo')
  await signUp(fixture, 'carla', 'Arantes')
  await fixture.ok(follow({ handle: 'arantes' }), {}, ana.as)

  const found = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ARAUJO' }),
    {},
    ana.as,
  )
  const byStart = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ar' }),
    {},
    ana.as,
  )
  const own = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ana' }),
    {},
    ana.as,
  )
  const short = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'a' }),
    {},
    ana.as,
  )

  expect(found).toEqual([
    { handle: 'araujo', name: 'Araújo', following: false },
  ])
  // "Ar" starts both; by name.
  expect(byStart).toEqual([
    { handle: 'arantes', name: 'Arantes', following: true },
    { handle: 'araujo', name: 'Araújo', following: false },
  ])
  expect(handles(own)).not.toContain('ana')
  expect(short).toEqual([])
  expect(JSON.stringify([found, byStart])).not.toContain('@')
})

test('a closed Perfil, a Bloqueio, an Oculto Perfil and a Pessoa without a Conta never come out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  // Handles from the names: 'bia-beto', 'bia-carla', 'bia-dani', 'bia-eva'.
  const beto = await signUp(fixture, 'beto', 'Bia Beto')
  const carla = await signUp(fixture, 'carla', 'Bia Carla')
  const dani = await signUp(fixture, 'dani', 'Bia Dani')
  await signUp(fixture, 'eva', 'Bia Eva')
  // A kid her Conta keeps, with no Conta of her own.
  await fixture.ok(personCreate({ name: 'Bia Lia' }), {}, ana.as)
  await fixture.ok(
    setProfilePublic({ person: beto.person, public: false }),
    {},
    beto.as,
  )
  // Carla blocks Ana: neither finds the other.
  await fixture.ok(block({ handle: 'ana' }), {}, carla.as)
  // The admin hides Eva's Perfil.
  const path = `people/${dani.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(
    profileHide({ handle: 'bia-eva', reason: 'Spam' }),
    {},
    dani.as,
  )

  const seen = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'bia' }),
    {},
    ana.as,
  )
  const byCarla = await fixture.ok(
    searchProfiles({ viewer: carla.person, query: 'ana' }),
    {},
    carla.as,
  )
  const byNobody = await fixture.ok(
    searchProfiles({ viewer: null, query: 'bia' }),
  )
  const byAdmin = await fixture.ok(
    searchProfiles({ viewer: dani.person, query: 'bia' }),
    {},
    dani.as,
  )

  expect(handles(seen)).toEqual(['bia-dani'])
  expect(byCarla).toEqual([])
  // The Bloqueio is between the two only.
  expect(handles(byNobody)).toEqual(['bia-carla', 'bia-dani'])
  // The admin passes the Oculto, not the closed Perfil nor the Bloqueio.
  expect(handles(byAdmin)).toEqual(['bia-carla', 'bia-eva'])
})

test('the suggestions are the public Perfis she shared a Sessão or a Casa with, not followed yet', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  await signUp(fixture, 'dani', 'Dani')
  await signUp(fixture, 'eva', 'Eva')
  await signUp(fixture, 'fabi', 'Fabi')
  // Two Sessões with Beto, one with Carla and Dani; Eva in none.
  for (const attendees of [
    ['ana', 'beto'],
    ['ana', 'beto', 'carla', 'dani'],
  ])
    await fixture.ok(recommendSession({ attendees, count: 3 }))
  // Fabi shares only a Casa with her.
  // Her Conta does not see Fabi's Pessoa, so the Casa is written as is.
  fixture.docs.write(
    'households/casa.md',
    `---
name: Casa
members: [ana, fabi]
created_by: ana
created_on: '2026-11-20'
---
`,
  )
  await fixture.ok(follow({ handle: 'dani' }), {}, ana.as)
  await fixture.ok(
    setProfilePublic({ person: 'carla', public: false }),
    {},
    carla.as,
  )

  const suggested = await fixture.ok(
    followSuggestions({ viewer: 'ana' }),
    {},
    ana.as,
  )

  expect(suggested).toEqual([
    { handle: 'beto', name: 'Beto', sessions: 2, household: false },
    { handle: 'fabi', name: 'Fabi', sessions: 0, household: true },
  ])
})
