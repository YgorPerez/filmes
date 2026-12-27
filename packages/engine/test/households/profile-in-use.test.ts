import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  accountDeletion,
  accountLogin,
  addHouseholdMember,
  addToHouseholdList,
  blocking,
  childBirthYearSet,
  claimLinkState,
  createClaimLink,
  createHousehold,
  deleteHousehold,
  deleteMyAccount,
  disconnectUnused,
  exportMyData,
  exportRatings,
  failures,
  flags,
  follow,
  grantAccess,
  householdProgress,
  householdTvs,
  listHouseholds,
  openableInCasa,
  openableProfiles,
  openInCasa,
  openProfile,
  orderHouseholdDebrid,
  pageSpeeds,
  pairTv,
  playsThroughDebrid,
  personCreate,
  personDelete,
  personKeepers,
  personView,
  platformKeys,
  playbackHouseholds,
  playbackPositions,
  profileHide,
  profileInCasa,
  profileInUse,
  readHousehold,
  readHouseholdAccess,
  readHouseholdDebrid,
  readHouseholdDeepl,
  readHouseholdList,
  readHouseholdOpenSubtitles,
  readHouseholdPassword,
  readVisiblePeople,
  recommendSession,
  removeHouseholdDebrid,
  removeHouseholdDeepl,
  removeHouseholdMember,
  removeHouseholdOpenSubtitles,
  removeKeeper,
  renameHousehold,
  restoreMyData,
  revokeAccess,
  revokeClaimLinks,
  revokeTv,
  sendAllToTrakt,
  setHouseholdDebrid,
  setHouseholdDeepl,
  setHouseholdDefaults,
  setHouseholdLogin,
  setHouseholdOpenSubtitles,
  setHouseholdPlayback,
  setHouseholdServices,
  setPlatformKey,
  setProfilePin,
  signInHousehold,
  titlesOverLimit,
  tvWatched,
  unfinishedFilms,
  unlockProfile,
  visibilityFor,
  type EngineServices,
  type OpenedProfile,
  type Run,
} from '../../src/index.ts'
import { signedUp } from '../consent.ts'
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

test('how a Casa is set up stays closed to who opened the profile and is not in it', async () => {
  const f = useFixture()
  await household(f)
  await f.ok(createHousehold({ name: 'Casa da Vera' }), {}, { owner: 'vera' })
  const vera = { household: 'casa-da-vera' }
  const settings = (of: { household: string }) => {
    const { household } = of
    return {
      'mudar o nome': renameHousehold({ ...of, name: 'Outra' }),
      'pôr alguém': addHouseholdMember({ ...of, person: 'vera' }),
      'tirar alguém': removeHouseholdMember({ ...of, person: 'vera' }),
      'mudar os Padrões': setHouseholdDefaults({ ...of, defaults: {} }),
      'mudar os Serviços': setHouseholdServices({ ...of, services: [] }),
      'ver as chaves': readHouseholdDebrid(of),
      'pôr uma chave': setHouseholdDebrid({
        ...of,
        service: 'real-debrid',
        key: 'segredo',
      }),
      'ordenar as chaves': orderHouseholdDebrid({ ...of, services: [] }),
      'tirar uma chave': removeHouseholdDebrid(of),
      'ver o DeepL': readHouseholdDeepl(of),
      'pôr o DeepL': setHouseholdDeepl({ ...of, key: 'segredo' }),
      'tirar o DeepL': removeHouseholdDeepl(of),
      'ver o OpenSubtitles': readHouseholdOpenSubtitles(of),
      'pôr o OpenSubtitles': setHouseholdOpenSubtitles({
        ...of,
        username: 'casa',
        password: 'segredo',
      }),
      'tirar o OpenSubtitles': removeHouseholdOpenSubtitles(of),
      'ver o acesso': readHouseholdAccess(of),
      'ver os aparelhos': householdTvs(household),
      'desligar um aparelho': revokeTv(household, 'a'),
      'limpar os aparelhos': disconnectUnused(household, []),
    }
  }
  const refusals = async (
    of: { household: string },
    options: { borrowed: string; openedBy?: string },
  ) => {
    const reasons: Record<string, string | undefined> = {}
    for (const [what, run] of Object.entries(settings(of))) {
      const done = await f.run<unknown, unknown>(run, {}, options)
      if (done.exitCode !== 0) reasons[what] = done.output.error.reason
    }
    return reasons
  }
  const all = Object.fromEntries(
    Object.keys(settings(vera)).map((what) => [what, 'borrowed_profile']),
  )
  // Bruno opened Vera's: her own Casa is not his. Nor is any without saying who.
  const byBruno = { borrowed: 'vera', openedBy: 'bruno' }
  expect(await refusals(vera, byBruno)).toEqual(all)
  expect(await refusals(casa, borrowed('vera'))).toEqual(all)
  // Whether it plays is no setting to a browser of the Casa, where nobody
  // signed in (#4068); to a Conta that is not in it, it is.
  const playing = playsThroughDebrid('casa-da-vera')
  expect(await f.ok(playing, {}, borrowed('vera'))).toBe(false)
  expect((await errorOf(f.run(playing, {}, byBruno)))?.reason).toBe(
    'borrowed_profile',
  )
  expect((await errorOf(f.run(playing, {}, borrowed('bruno'))))?.code).toBe(
    'unknown_household',
  )
  // What is on it is still hers to see and to change.
  const film = 'tt9000301'
  expect(await f.ok(readHousehold(vera), {}, byBruno)).toMatchObject({
    name: 'Casa da Vera',
    members: ['vera'],
  })
  await f.ok(addToHouseholdList({ ...vera, film }), {}, byBruno)
  // In the Casa of both, the settings open; not its password nor another device.
  expect(await f.ok(householdTvs(CASA), {}, byBruno)).toEqual([])
  await f.ok(renameHousehold({ ...casa, name: 'Casa nossa' }), {}, byBruno)
  const reason = async <A, E>(run: Effect.Effect<A, E, EngineServices | Run>) =>
    (await errorOf(f.run(run, {}, byBruno)))?.reason
  expect(await reason(pairTv(CASA))).toBe('borrowed_profile')
  expect(await reason(setHouseholdLogin(CASA, 'nossa-casa', 'senha'))).toBe(
    'borrowed_profile',
  )
  expect(await reason(readHouseholdPassword(casa))).toBe('borrowed_profile')
})

test("a child's profile reads her Casas and watches in them", async () => {
  const f = useFixture()
  await household(f)
  const as = { borrowed: 'teo', openedBy: 'vera' }
  await f.ok(readHouseholdList(casa), {}, as)
  await f.ok(householdProgress(casa), {}, as)
  await f.ok(playbackPositions(), {}, as)
  await f.ok(unfinishedFilms(), {}, as)
  await f.ok(tvWatched(casa, 'tt9000301', [{ person: 'teo' }]), {}, as)
  expect((await f.ok(personView('teo'), {}, as)).seen).toMatchObject([
    { film: 'tt9000301' },
  ])
  // As herself alone.
  expect(
    (await f.run(tvWatched(casa, 'tt9000301', [{ person: 'iara' }]), {}, as))
      .exitCode,
  ).not.toBe(0)
})

test("a child's profile does not touch her own age, whoever opened it", async () => {
  const f = useFixture()
  await household(f)
  const year = (birthYear: number | null) =>
    childBirthYearSet({ person: 'teo', birthYear })
  await f.ok(year(2016), {}, AS_BRUNO)
  const reason = reasonAs(f, 'teo')
  expect(await reason(year(null))).toBe('borrowed_profile')
  expect(await reason(year(2010))).toBe('borrowed_profile')
  expect(
    await f.ok(titlesOverLimit(['teo'], ['tt9000101', 'tt9000104'])),
  ).toEqual(['tt9000104'])
  await f.ok(year(null), {}, AS_BRUNO)
  expect(await reason(year(2016))).toBe('borrowed_profile')
  expect(await f.ok(titlesOverLimit(['teo'], ['tt9000104']))).toEqual([])
})

test('nobody is brought into a Casa from a profile someone else opened', async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  // Bruno keeps Rosa, and Vera is in the Casa of both.
  const byVera = { borrowed: 'bruno', openedBy: 'vera' }
  const refused = async (run: ReturnType<typeof addHouseholdMember>) =>
    (await errorOf(f.run(run, {}, byVera)))?.reason
  expect(await refused(addHouseholdMember({ ...casa, person: 'rosa' }))).toBe(
    'borrowed_profile',
  )
  expect(
    await refused(
      createHousehold({ name: 'Outra', members: ['vera', 'rosa'] }),
    ),
  ).toBe('borrowed_profile')
  expect((await f.ok(listHouseholds({}), {}, bruno)).households).toHaveLength(1)
  expect((await f.ok(readHousehold(casa), {}, bruno)).members).not.toContain(
    'rosa',
  )
})

test("a child's profile reaches no title over her limit", async () => {
  const f = useFixture()
  await household(f)
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    AS_BRUNO,
  )
  const as = { borrowed: 'teo', openedBy: 'vera' }
  // L, 12, no rating, and one the Catálogo lacks.
  const titles = ['tt9000101', 'tt9000104', 'tt9000301', 'tt1']
  expect(await f.ok(titlesOverLimit(['teo'], titles), {}, as)).toEqual(
    titles.slice(1),
  )
  expect(await f.ok(titlesOverLimit(['iara'], titles), {}, as)).toEqual([])
  const asked = {
    attendees: ['teo', 'vera'],
    count: 3,
    filters: { maxAgeRating: '18' as const },
  }
  const over = async (films: readonly { readonly id: string }[]) => {
    expect(films.length).toBeGreaterThan(0)
    const ids = films.map((film) => film.id)
    return f.ok(titlesOverLimit(['teo'], ids))
  }
  const opened = await f.ok(recommendSession(asked), {}, as)
  expect(await over(opened.films)).toEqual([])
  const again = { ...asked, session: opened.session.id }
  expect(
    await over((await f.ok(recommendSession(again), {}, as)).films),
  ).toEqual([])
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

test('fresh from Google, her own opens without its PIN, and no other does', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  await f.ok(setProfilePin('vera', PIN), {}, vera)
  await f.ok(setProfilePin('bruno', PIN), {}, bruno)
  const opened = await f.ok(
    openProfile({ person: 'vera', fromGoogle: true }),
    {},
    vera,
  )
  expect(await stands(f, opened, vera)).toBe('vera')
  expect(
    (
      await errorOf(
        f.run(
          openProfile({ person: 'bruno', ...casa, fromGoogle: true }),
          {},
          vera,
        ),
      )
    )?.reason,
  ).toBe('profile_locked')
  // The PIN set again closes it, as any other.
  await f.ok(setProfilePin('vera', PIN), {}, vera)
  expect(await stands(f, opened, vera)).toBeNull()
})

test('the faces she may open are those of every Casa of hers, and hers without one', async () => {
  const f = useFixture()
  const { bruno, vera } = await household(f)
  await f.ok(setProfilePin('bruno', PIN), {}, bruno)
  await f.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }), {}, bruno)
  await f.ok(createHousehold({ name: 'Casa da Vera' }), {}, { owner: 'vera' })
  const { own, households } = await f.ok(openableProfiles, {}, vera)
  expect(own).toEqual({
    person: 'vera',
    name: 'Vera',
    avatar: { initial: 'V', color: expect.any(Number) },
  })
  expect(households.map(({ name }) => name)).toEqual([
    'Casa da Vera',
    'Casa do Bruno',
  ])
  const faces = households[1]!.faces
  expect(faces.map(({ person }) => person).toSorted()).toEqual([
    'bruno',
    'iara',
    'teo',
    'vera',
  ])
  expect(faces.find(({ person }) => person === 'bruno')).toMatchObject({
    pin: true,
  })
  // That he is a child, and neither his age nor his limit.
  expect(faces.find(({ person }) => person === 'teo')?.child).toBe(true)
  // Out of them all, only hers is left; nobody else reads her list.
  await f.ok(
    deleteHousehold({ household: households[0]!.id }),
    {},
    { owner: 'vera' },
  )
  await f.ok(
    removeHouseholdMember({ household: households[1]!.id, person: 'vera' }),
    {},
    vera,
  )
  expect(await f.ok(openableProfiles, {}, vera)).toMatchObject({
    own: { person: 'vera' },
    households: [],
  })
  for (const as of [borrowed('vera'), {}])
    expect((await f.run(openableProfiles, {}, as)).exitCode).not.toBe(0)
})

test('her login says that she has a PIN, as soon as she has one', async () => {
  const f = useFixture()
  const { vera } = await household(f)
  await f.ok(signedUp({ sub: 'vera', email: 'vera@example.org', name: 'Vera' }))
  const pinned = async () => {
    const login = await f.ok(accountLogin(vera.account))
    expect(login?.person).toBe('vera')
    return login?.pinned
  }
  expect(await pinned()).toBeUndefined()
  await f.ok(setProfilePin('vera', PIN), {}, vera)
  expect(await pinned()).toBe(true)
  expect(await pinned()).toBe(true)
  await f.ok(setProfilePin('vera', null), {}, vera)
  expect(await pinned()).toBeUndefined()
})

/** A browser that entered Bruno's Casa with its password (#3679). */
async function casaBrowser(f: Fixture) {
  const password = () =>
    f.ok(setHouseholdLogin(CASA, 'sala-bruno', 'uma senha'), {}, AS_BRUNO)
  await password()
  const access = await f.ok(signInHousehold('sala-bruno', 'uma senha'))
  const open = (person: string, proofs: string[] = []) =>
    f.ok(openInCasa(access, person, proofs))
  const still = async (opened: OpenedProfile | null, proofs: string[] = []) =>
    (await f.ok(profileInCasa(access, opened!, proofs)))?.person ?? null
  const unlock = async (person: string) =>
    (await f.ok(unlockProfile(access, person, PIN))).unlock
  return { access, password, open, still, unlock }
}

test('the Casa’s password opens who is in it, until she leaves or it is another', async () => {
  const f = useFixture()
  const { vera } = await household(f)
  const { access, password, open, still } = await casaBrowser(f)
  expect(await open('rosa')).toBeNull()
  const opened = await open('iara')
  expect(await still(opened)).toBe('iara')
  const iara = { ...casa, person: 'iara' }
  await f.ok(removeHouseholdMember(iara), {}, AS_BRUNO)
  expect(await still(opened)).toBeNull()
  await f.ok(addHouseholdMember(iara), {}, AS_BRUNO)
  expect(await still(opened)).toBeNull()
  // Vera's Conta is not that browser: it opens nothing by her name.
  expect(await stands(f, opened!, vera)).toBeNull()

  const again = await open('iara')
  const { own, households } = await f.ok(openableInCasa(access))
  expect(own).toBeNull()
  expect(households).toMatchObject([{ id: CASA, name: 'Casa do Bruno' }])
  expect(households[0]!.faces).toHaveLength(4)
  await password()
  for (const run of [
    f.run(openInCasa(access, 'iara', [])),
    f.run(profileInCasa(access, again!, [])),
    f.run(openableInCasa(access)),
  ])
    expect((await errorOf(run))?.reason).toBe('household_access_ended')
})

test('there a PIN takes its proof at every reading, and a new one closes it', async () => {
  const f = useFixture()
  const { bruno } = await household(f)
  const { open, still, unlock } = await casaBrowser(f)
  const free = await open('bruno')
  await f.ok(setProfilePin('bruno', PIN), {}, bruno)
  expect(await still(free)).toBeNull()
  expect(await open('bruno')).toBeNull()
  const proof = await unlock('bruno')
  // The proof does not open again what was open without a PIN.
  expect(await still(free, [proof])).toBeNull()
  const opened = await open('bruno', [proof])
  expect(await still(opened, [proof])).toBe('bruno')
  expect(await still(opened)).toBeNull()
  expect(await open('iara', [proof])).toMatchObject({ pin: null })
  await f.ok(setProfilePin('bruno', PIN), {}, bruno)
  expect(await still(opened, [proof])).toBeNull()
  expect(await still(opened, [await unlock('bruno')])).toBeNull()
})
