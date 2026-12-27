import { expect, test } from 'vite-plus/test'
import {
  PLAYBACK_TERMS,
  acceptPlaybackTerms,
  addHouseholdMember,
  castProfile,
  createHousehold,
  pairTv,
  playbackCredential,
  playCredential,
  setHouseholdPlayback,
  signIn,
  tvProfiles,
} from '../../src/index.ts'
import { accountRow, asAdmin, setAccountRow, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Termos de reprodução (#2611): in a Casa that plays, who plays accepts them
// once per version, on the Conta that answers for her, before any source.

const CASA = 'casa-do-bruno'
const errorOf = async (outcome: ReturnType<Fixture['run']>) => {
  const result = await outcome
  return result.exitCode === 0 ? null : result.output.error
}

/** A new Conta in a Casa of her own that an admin let play, and its TV. */
async function playingConta(f: Fixture) {
  const admin = await asAdmin(f)
  const ana = await signUp(f, 'ana-sub', 'Ana Paula')
  const { household } = await f.ok(
    createHousehold({ name: 'Casa da Ana' }),
    {},
    ana.as,
  )
  await f.ok(setHouseholdPlayback({ household, enabled: true }), {}, admin)
  const { deviceToken } = await f.ok(pairTv(household), {}, ana.as)
  return { ...ana, household, deviceToken }
}

const accepted = (f: Fixture, account: string) =>
  accountRow(
    f,
    'SELECT playback_terms_version AS version, playback_terms_on AS day FROM accounts WHERE id = ?',
    account,
  )

test('a Conta resolves no source until she accepts the terms in force, and the acceptance keeps its day and version', async () => {
  const f = useFixture()
  const { person, as, household, account } = await playingConta(f)
  const play = () => f.run(playCredential(household, [person], null), {}, as)

  expect(await errorOf(play())).toMatchObject({
    code: 'invalid_usage',
    reason: 'playback_terms',
  })
  // What plays is still listed: the play action shows, its first tap asks.
  expect(
    (await f.run(playbackCredential(household, [person], null), {}, as))
      .exitCode,
  ).toBe(0)

  expect(
    await errorOf(
      f.run(
        acceptPlaybackTerms({ household, person, version: 0, token: null }),
        {},
        as,
      ),
    ),
  ).toMatchObject({ reason: 'playback_terms' })
  expect(
    await f.ok(
      acceptPlaybackTerms({
        household,
        person,
        version: PLAYBACK_TERMS.version,
        token: null,
      }),
      {},
      as,
    ),
  ).toEqual({ person, version: PLAYBACK_TERMS.version, on: '2026-11-20' })
  expect(await accepted(f, account)).toEqual({
    version: PLAYBACK_TERMS.version,
    day: '2026-11-20',
  })
  expect((await play()).exitCode).toBe(0)
})

test('an older version asks again', async () => {
  const f = useFixture()
  const { person, as, household, account } = await playingConta(f)
  await f.ok(
    acceptPlaybackTerms({
      household,
      person,
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    as,
  )
  await setAccountRow(
    f,
    'UPDATE accounts SET playback_terms_version = ? WHERE id = ?',
    PLAYBACK_TERMS.version - 1,
    account,
  )
  expect(
    await errorOf(f.run(playCredential(household, [person], null), {}, as)),
  ).toMatchObject({ reason: 'playback_terms' })
})

test('a Casa that does not play says so before the terms', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana-sub', 'Ana Paula')
  const { household } = await f.ok(
    createHousehold({ name: 'Casa da Ana' }),
    {},
    ana.as,
  )
  expect(
    await errorOf(
      f.run(playCredential(household, [ana.person], null), {}, ana.as),
    ),
  ).toMatchObject({ reason: 'playback_off' })
})

test('the TV lists the profiles still to accept, with the text, and one accepts there', async () => {
  const f = useFixture()
  const { person, household, deviceToken } = await playingConta(f)

  const before = await f.ok(tvProfiles(deviceToken))
  expect(before).toMatchObject({
    playback: true,
    playbackTerms: {
      version: PLAYBACK_TERMS.version,
      text: PLAYBACK_TERMS.text,
      pending: [person],
    },
  })
  expect(
    await errorOf(
      f.run(playCredential(household, [person], deviceToken, undefined)),
    ),
  ).toMatchObject({ reason: 'playback_terms' })

  // Only a profile of the TV's Casa.
  expect(
    await errorOf(
      f.run(
        acceptPlaybackTerms({
          household,
          person: 'bruno',
          version: PLAYBACK_TERMS.version,
          token: deviceToken,
        }),
      ),
    ),
  ).not.toBeNull()
  await f.ok(
    acceptPlaybackTerms({
      household,
      person,
      version: PLAYBACK_TERMS.version,
      token: deviceToken,
    }),
  )
  expect(await f.ok(tvProfiles(deviceToken))).not.toHaveProperty(
    'playbackTerms',
  )
  expect(
    (await f.run(playCredential(household, [person], deviceToken))).exitCode,
  ).toBe(0)
})

test('a profile with no Conta of its own plays on the acceptance of the Conta that keeps her', async () => {
  const f = useFixture()
  // Vera, a Dono of before sign-up, keeps every Pessoa of the fixture.
  const vera = await f.ok(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: 'Vera' }),
  )
  if (vera.kind !== 'account') throw new Error('no account')
  const { deviceToken } = await f.ok(pairTv(CASA), {}, { owner: 'bruno' })

  expect(await f.ok(tvProfiles(deviceToken))).toMatchObject({
    playbackTerms: { pending: ['bruno', 'iara', 'teo'] },
  })
  expect(
    await errorOf(f.run(playCredential(CASA, ['teo'], deviceToken))),
  ).toMatchObject({ reason: 'playback_terms' })

  await f.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'teo',
      version: PLAYBACK_TERMS.version,
      token: deviceToken,
    }),
  )
  expect(await accepted(f, vera.account)).toMatchObject({
    version: PLAYBACK_TERMS.version,
  })
  expect(
    (await f.run(playCredential(CASA, ['teo'], deviceToken))).exitCode,
  ).toBe(0)
})

test('on a TV, every profile that watches has accepted: one who did does not play for one who did not', async () => {
  const f = useFixture()
  // Vera keeps the fixture's Pessoas; Bia, with a Conta of her own, joins.
  await f.ok(signIn({ sub: 'g-vera', email: 'vera@example.org', name: 'Vera' }))
  const bia = await signUp(f, 'bia-sub', 'Bia')
  await f.ok(
    addHouseholdMember({ household: CASA, person: bia.person }),
    {},
    { owner: 'bruno' },
  )
  const { deviceToken } = await f.ok(pairTv(CASA), {}, { owner: 'bruno' })
  await f.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'teo',
      version: PLAYBACK_TERMS.version,
      token: deviceToken,
    }),
  )
  const play = (attendees: string[]) =>
    f.run(playCredential(CASA, attendees, deviceToken))

  expect((await play(['teo'])).exitCode).toBe(0)
  // Whichever profile the TV names first, Bia has not accepted.
  expect(await errorOf(play(['teo', bia.person]))).toMatchObject({
    reason: 'playback_terms',
  })
  expect(await errorOf(play([bia.person, 'teo']))).toMatchObject({
    reason: 'playback_terms',
  })
  expect(await f.ok(tvProfiles(deviceToken))).toMatchObject({
    playbackTerms: { pending: [bia.person] },
  })
})

test('a Pessoa no Conta answers for plays on the acceptance of the Conta that asks', async () => {
  const f = useFixture()
  const { person, as, household, account } = await playingConta(f)
  await setAccountRow(
    f,
    'UPDATE accounts SET person = ? WHERE id = ?',
    'no-one',
    account,
  )
  // Her own Pessoa has no Conta now: the Conta that asks answers for her.
  expect(
    await errorOf(f.run(playCredential(household, [person], null), {}, as)),
  ).toMatchObject({ reason: 'playback_terms' })
  await f.ok(
    acceptPlaybackTerms({
      household,
      person,
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    as,
  )
  expect(await accepted(f, account)).toMatchObject({
    version: PLAYBACK_TERMS.version,
  })
  expect(
    (await f.run(playCredential(household, [person], null), {}, as)).exitCode,
  ).toBe(0)
})

test('a Chromecast gets the Casa with the signed-in Pessoa alone, and what she still has to accept (#4029)', async () => {
  const f = useFixture()
  const { person, as, household } = await playingConta(f)
  const guest = await signUp(f, 'rui-sub', 'Rui Lima')

  const { casa } = await f.ok(castProfile(household), {}, as)
  expect(casa).toMatchObject({
    household,
    name: 'Casa da Ana',
    profiles: [{ person, name: 'Ana Paula' }],
    playback: true,
    playbackTerms: { pending: [person] },
  })
  expect(casa.profiles).toHaveLength(1)
  expect(
    await errorOf(f.run(castProfile(household), {}, guest.as)),
  ).toMatchObject({ code: 'unknown_household' })
})
