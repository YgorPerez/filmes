// "Amigos que viram" (#600, map #459): on a film's page, what the Pessoas
// she follows left public in the Diário about that film, the latest entry
// of each, and the average of their Notas when 2 or more gave one. Every
// entry goes through the visibility rule.

import { describe, expect, test } from 'vite-plus/test'
import {
  diaryAdd,
  follow,
  friendsWatched,
  setProfilePublic,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const FILM = 'tt9000101'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

describe('Amigos que viram', () => {
  test('counts only the public entries of whom she follows', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    const dani = await signUp(fixture, 'dani', 'Dani')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    const shown = await fixture.ok(
      diaryAdd({
        film: FILM,
        watched: '2026-11-18',
        rating: 8,
        writeup: 'O farol no fim.',
        spoiler: true,
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      diaryAdd({ film: FILM, rating: 3, visibility: 'private' }),
      {},
      caio.as,
    )
    await fixture.ok(diaryAdd({ film: FILM, rating: 10 }), {}, dani.as)
    await fixture.ok(diaryAdd({ film: 'tt9000102', rating: 9 }), {}, beto.as)

    const friends = await fixture.ok(
      friendsWatched({ film: FILM, viewer: 'ana' }),
    )

    expect(friends).toEqual({
      film: FILM,
      average: null,
      friends: [
        {
          person: { handle: 'beto', name: 'Beto' },
          entry: {
            id: shown.id,
            watched: '2026-11-18',
            rating: 8,
            rewatched: false,
            writeup: 'O farol no fim.',
            spoiler: true,
          },
        },
      ],
    })
  })

  test('takes the latest entry of each and averages 2 or more Notas', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    const eva = await signUp(fixture, 'eva', 'Eva')
    for (const handle of ['beto', 'caio', 'eva'])
      await fixture.ok(follow({ handle }), {}, ana.as)
    await fixture.ok(
      diaryAdd({ film: FILM, watched: '2026-10-01', rating: 5 }),
      {},
      beto.as,
    )
    await fixture.ok(
      diaryAdd({
        film: FILM,
        watched: '2026-11-10',
        rating: 9,
        rewatched: true,
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      diaryAdd({ film: FILM, watched: '2026-11-15', rating: 6 }),
      {},
      caio.as,
    )
    await fixture.ok(
      diaryAdd({ film: FILM, watched: '2026-11-19' }),
      {},
      eva.as,
    )

    const friends = await fixture.ok(
      friendsWatched({ film: FILM, viewer: 'ana' }),
    )

    expect(
      friends.friends.map((f) => [f.person.handle, f.entry.rating]),
    ).toEqual([
      ['eva', null],
      ['caio', 6],
      ['beto', 9],
    ])
    expect(friends.average).toBe(7.5)
  })

  test('a followed Pessoa who closes her Perfil drops out, and nobody logged in has no friends', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(diaryAdd({ film: FILM, rating: 7 }), {}, beto.as)
    await fixture.ok(
      setProfilePublic({ person: 'beto', public: false }),
      {},
      beto.as,
    )

    const closed = await fixture.ok(
      friendsWatched({ film: FILM, viewer: 'ana' }),
    )
    const nobody = await fixture.ok(
      friendsWatched({ film: FILM, viewer: null }),
    )

    expect(closed.friends).toEqual([])
    expect(nobody).toEqual({ film: FILM, friends: [], average: null })
  })
})
