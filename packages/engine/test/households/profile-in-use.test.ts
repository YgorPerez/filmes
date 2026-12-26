import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  accountDeletion,
  addHouseholdMember,
  blocking,
  claimLinkState,
  createClaimLink,
  createHousehold,
  deleteHousehold,
  deleteMyAccount,
  exportMyData,
  exportRatings,
  failures,
  flags,
  follow,
  grantAccess,
  listHouseholds,
  openProfile,
  pageSpeeds,
  personCreate,
  personDelete,
  personKeepers,
  personView,
  platformKeys,
  playbackHouseholds,
  profileHide,
  profileInUse,
  readHousehold,
  readVisiblePeople,
  removeHouseholdMember,
  removeKeeper,
  restoreMyData,
  revokeAccess,
  revokeClaimLinks,
  sendAllToTrakt,
  setHouseholdPlayback,
  setPlatformKey,
  setProfilePin,
  visibilityFor,
  type EngineServices,
  type OpenedProfile,
  type Run,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { AS_BRUNO, casa, CASA, errorOf, signUp } from './support.ts'

const PIN = '0482'
const by = {
  author: { name: 'Bruno', email: 'bruno@example.org' },
}

/** Bruno (admin) and Vera with their Contas; Vera is in Bruno's Casa, with
 * Iara and Teo, who have none. */
async function household(f: Fixture) {
  const file = 'people/bruno.md'
  f.docs.write(
    file,
    f.docs.read(file).replace('owner: true', 'owner: true\nadmin: true'),
  )
  const bruno = await signUp(f, 'bruno', 'Bruno')
  const vera = await signUp(f, 'vera', 'Vera')
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  const as = ({ account }: { account: string }) => ({ account })
  return { bruno: as(bruno), vera: as(vera) }
}

const borrowed = (person: string) => ({ borrowed: person })

/** Why a run in `person`'s opened profile is refused. */
const reasonAs =
  (f: Fixture, person: string) =>
  async <A, E>(run: Effect.Effect<A, E, EngineServices | Run>) =>
    (await errorOf(f.run(run, {}, borrowed(person))))?.reason

/** Which of these did not answer that they take a sign-in of one's own. */
async function notRefused(
  asked: Record<string, ReturnType<ReturnType<typeof reasonAs>>>,
) {
  const open: string[] = []
  for (const [what, said] of Object.entries(asked))
    if ((await said) !== 'borrowed_profile') open.push(what)
  return open
}

test('what takes her own sign-in refuses in a profile someone else opened', async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  const { account } = bruno
  const reason = reasonAs(f, 'bruno')
  // All of these are Bruno's to do, an admin who keeps Iara and Teo.
  const closed = {
    'baixar os dados': reason(exportMyData({ account })),
    'exportar as Notas': reason(exportRatings('bruno', 'imdb')),
    'mandar tudo ao Trakt': reason(sendAllToTrakt({ person: 'bruno' })),
    'restaurar um pacote': reason(
      restoreMyData({
        account,
        zip: new Uint8Array(),
        dryRun: true,
      }),
    ),
    'ver a exclusão da Conta': reason(accountDeletion),
    'excluir a Conta': reason(deleteMyAccount({ confirm: 'bruno' })),
    'pôr o PIN': reason(setProfilePin('bruno', PIN)),
    'tirar o PIN': reason(setProfilePin('bruno', null)),
    'pôr o PIN de quem ele cuida': reason(setProfilePin('iara', PIN)),
    'fazer um link de reivindicação': reason(
      createClaimLink({ person: 'iara' }),
    ),
    'desligar o link': reason(revokeClaimLinks({ person: 'iara' })),
    'ver o link': reason(claimLinkState('iara')),
    'ver quem cuida': reason(personKeepers('bruno')),
    'tirar quem cuida': reason(
      removeKeeper({ person: 'bruno', keeper: 'vera' }),
    ),
    'dar acesso': reason(
      grantAccess({
        ...by,
        person: 'iara',
        email: 'i@example.org',
      }),
    ),
    'tirar acesso': reason(revokeAccess({ ...by, person: 'vera' })),
    'excluir uma Pessoa': reason(personDelete({ ...by, person: 'rosa' })),
    'excluir a Casa': reason(deleteHousehold(casa)),
  }
  expect(await notRefused(closed)).toEqual([])
  // And with his own sign-in they are his: nothing above happened.
  expect(await f.ok(accountDeletion, {}, bruno)).toMatchObject({
    handle: 'bruno',
  })
  expect((await f.ok(readHousehold(casa), {}, AS_BRUNO)).members).toContain(
    'vera',
  )
  expect(await f.ok(claimLinkState('iara'), {}, bruno)).toMatchObject({
    claimable: true,
    live: null,
  })
  await f.ok(openProfile({ person: 'bruno' }), {}, bruno)
})

test("an admin's operations refuse in the admin's profile someone else opened", async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  const reason = reasonAs(f, 'bruno')
  const closed = {
    'ler as Denúncias': reason(flags({})),
    'ler as falhas': reason(failures),
    'ler a velocidade': reason(pageSpeeds),
    'ver as Casas que tocam': reason(playbackHouseholds),
    'liberar a reprodução': reason(
      setHouseholdPlayback({ ...casa, enabled: true }),
    ),
    'ver as Chaves do Finder': reason(platformKeys),
    'pôr uma Chave do Finder': reason(
      setPlatformKey({
        service: 'real-debrid',
        key: 'segredo',
      }),
    ),
  }
  expect(await notRefused(closed)).toEqual([])
  await f.ok(platformKeys, {}, bruno)
})

test('a run in an opened profile takes no other name', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  const refused = [
    { borrowed: 'vera', ...bruno },
    { borrowed: 'vera', ...vera },
    { borrowed: 'vera', account: null },
    { borrowed: 'vera', owner: 'bruno' },
    { borrowed: '' },
  ]
  for (const options of refused)
    expect((await errorOf(f.run(readVisiblePeople, {}, options)))?.reason).toBe(
      'borrowed_profile',
    )
  // An answer kept for her own sign-in is not the opened profile's.
  const seen = await f.ok(readVisiblePeople, {}, borrowed('vera'))
  expect(seen.map((p) => p.slug)).toContain('vera')
})

test('a profile with no Conta is only herself and her Casas, never everything', async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  await f.ok(createHousehold({ name: 'Casa da Vera' }), {}, { owner: 'vera' })
  const as = borrowed('teo')
  expect(
    (await f.ok(readVisiblePeople, {}, as)).map((person) => person.slug),
  ).toEqual(['teo'])
  expect(await f.ok(personView('teo'), {}, as)).toMatchObject({ person: 'teo' })
  for (const other of ['bruno', 'vera', 'iara', 'rosa'])
    expect((await errorOf(f.run(personView(other), {}, as)))?.code).toBe(
      'unknown_person',
    )
  const { households } = await f.ok(listHouseholds({}), {}, as)
  expect(households.map((h) => h.household)).toEqual([CASA])
  expect(await f.ok(readHousehold(casa), {}, as)).toMatchObject(casa)
  await expect(
    errorOf(f.run(readHousehold({ household: 'casa-da-vera' }), {}, as)),
  ).resolves.toMatchObject({ code: 'unknown_household' })
  // She changes no Casa, and leaves no Pessoa behind that no one keeps.
  await expect(
    errorOf(f.run(removeHouseholdMember({ ...casa, person: 'teo' }), {}, as)),
  ).resolves.toMatchObject({ reason: 'not_owner' })
  await expect(
    errorOf(f.run(personCreate({ ...by, name: 'Nina' }), {}, as)),
  ).resolves.toMatchObject({ reason: 'borrowed_profile' })
  expect(
    (await f.ok(readVisiblePeople, {}, bruno)).map((p) => p.name),
  ).not.toContain('Nina')
})

test('nothing of an admin comes with the profile, nor of a Conta with one that has none', async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  await f.ok(profileHide({ handle: 'vera', reason: 'teste' }), {}, bruno)
  const sees = async (options: object) =>
    (await f.ok(visibilityFor('bruno'), {}, options)).canSeeProfile('vera')
  expect(await sees(bruno)).toBe(true)
  expect(await sees(borrowed('bruno'))).toBe(false)
  const reason = reasonAs(f, 'teo')
  expect(await reason(follow({ handle: 'bruno' }))).toBe('no_account')
  expect(await reason(blocking)).toBe('no_account')
})

const stands = async (
  f: Fixture,
  opened: OpenedProfile,
  as: { account: string },
) => (await f.ok(profileInUse(opened), {}, as))?.person ?? null

const inCasa = (person: string, pin?: string) =>
  openProfile({ person, ...casa, pin })

test('a Conta opens who shares a Casa with it, and no one else', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  await f.ok(createHousehold({ name: 'Casa da Vera' }), {}, { owner: 'vera' })
  expect(await stands(f, await f.ok(inCasa('teo'), {}, vera), vera)).toBe('teo')
  const refused = async (input: Parameters<typeof openProfile>[0], as = vera) =>
    (await errorOf(f.run(openProfile(input), {}, as)))?.code
  // Not in that Casa, no Casa named, a Casa of hers he is not in, no one.
  expect(await refused({ person: 'rosa', ...casa })).toBe('unknown_person')
  expect(await refused({ person: 'bruno' })).toBe('unknown_person')
  expect(
    await refused({ person: 'vera', household: 'casa-da-vera' }, bruno),
  ).toBe('unknown_person')
  expect(await refused({ person: 'ninguem', ...casa })).toBe('unknown_person')
  // Nor does an opened profile open another, nor someone without a Conta.
  for (const as of [borrowed('vera'), {}, { owner: 'teo' }])
    expect((await f.run(inCasa('iara'), {}, as)).exitCode).not.toBe(0)
})

test('the profile closes when either leaves the Casa, even if she comes back', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  for (const gone of ['iara', 'vera']) {
    const opened = await f.ok(inCasa('iara'), {}, vera)
    expect(await stands(f, opened, vera)).toBe('iara')
    const member = { ...casa, person: gone }
    await f.ok(removeHouseholdMember(member), {}, AS_BRUNO)
    expect(await stands(f, opened, vera)).toBeNull()
    await f.ok(addHouseholdMember(member), {}, AS_BRUNO)
    expect(await stands(f, opened, vera)).toBeNull()
  }
  // Another Conta does not take it, though it is in the Casa too.
  const opened = await f.ok(inCasa('iara'), {}, vera)
  expect(await stands(f, opened, bruno)).toBeNull()
  await f.ok(deleteHousehold(casa), {}, AS_BRUNO)
  expect(await stands(f, opened, vera)).toBeNull()
})

test('a PIN is asked at every opening, and a new one closes what was open', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  const pin = (value: string | null) =>
    f.ok(setProfilePin('bruno', value), {}, bruno)
  const free = await f.ok(inCasa('bruno'), {}, vera)
  await pin(PIN)
  expect(await stands(f, free, vera)).toBeNull()
  for (const wrong of [undefined, '', '1111', '04820'])
    expect(
      (await errorOf(f.run(inCasa('bruno', wrong), {}, vera)))?.reason,
    ).toBe('profile_locked')
  const opened = await f.ok(inCasa('bruno', PIN), {}, vera)
  expect(await stands(f, opened, vera)).toBe('bruno')
  // The same number again is another PIN.
  await pin(PIN)
  expect(await stands(f, opened, vera)).toBeNull()
  const again = await f.ok(inCasa('bruno', PIN), {}, vera)
  await pin(null)
  expect(await stands(f, again, vera)).toBeNull()
})

test('back to her own profile takes her own PIN, and no Casa', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  await f.ok(setProfilePin('vera', PIN), {}, vera)
  await f.ok(removeHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  const own = (pin?: string) => openProfile({ person: 'vera', pin })
  expect((await errorOf(f.run(own(), {}, vera)))?.reason).toBe('profile_locked')
  const opened = await f.ok(own(PIN), {}, vera)
  expect(await f.ok(profileInUse(opened), {}, vera)).toMatchObject({
    own: true,
  })
  expect(await stands(f, opened, bruno)).toBeNull()
})

test('wrong PINs on her own Conta wait apart, never in her opened profile', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  await f.ok(setProfilePin('vera', PIN), {}, vera)
  for (let i = 0; i < 5; i++) await f.run(inCasa('vera', '1111'), {}, bruno)
  expect((await errorOf(f.run(inCasa('vera', PIN), {}, bruno)))?.code).toBe(
    'rate_limited',
  )
  await f.ok(openProfile({ person: 'vera', pin: PIN }), {}, vera)
})
