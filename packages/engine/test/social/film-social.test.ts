// "Em N Listas" and "Nos Favoritos de" (#1174, map #1173): on a film's
// page, the public Listas that hold the film and the Pessoas who have it
// among their Favoritos, the ones of whom she follows first; and the
// Favoritos on the Perfil. Every one goes through the visibility rule.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  block,
  favoritedBy,
  favoritesSet,
  follow,
  listCreate,
  listsWithFilm,
  profileHide,
  publicProfile,
  reloadData,
  setProfilePublic,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const FILM = 'tt9000101'
const OTHER = 'tt9000102'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** Ana, who follows Beto, and Caio and Dani, whom she does not. */
const four = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const dani = await signUp(fixture, 'dani', 'Dani')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  return { ana, beto, caio, dani }
}

const favorite = (
  fixture: Fixture,
  who: { person: string; as: RunOptions },
  films: readonly string[],
) => fixture.ok(favoritesSet({ person: who.person, films }), {}, who.as)

const fiveLists = async (
  fixture: Fixture,
  { ana, beto, caio, dani }: Awaited<ReturnType<typeof four>>,
) => {
  const ofCaio = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: FILM }, { film: OTHER }] }),
    {},
    caio.as,
  )
  const ofBeto = await fixture.ok(
    listCreate({ title: 'Mar', ranked: true, items: [{ film: FILM }] }),
    {},
    beto.as,
  )
  await fixture.ok(
    listCreate({
      title: 'Segredo',
      visibility: 'private',
      items: [{ film: FILM }],
    }),
    {},
    dani.as,
  )
  await fixture.ok(
    listCreate({
      title: 'Minha, privada',
      visibility: 'private',
      items: [{ film: FILM }],
    }),
    {},
    ana.as,
  )
  await fixture.ok(
    listCreate({ title: 'Outro', items: [{ film: OTHER }] }),
    {},
    dani.as,
  )
  return { ofBeto, ofCaio }
}

// Em N Listas:
test('lists the public Listas with the film, whom she follows first', async () => {
  const fixture = useFixture()
  const { ofBeto, ofCaio } = await fiveLists(fixture, await four(fixture))

  const lists = await fixture.ok(listsWithFilm({ film: FILM, viewer: 'ana' }))

  expect(lists).toEqual({
    film: FILM,
    title: 'O Farol de Areia',
    kind: 'film',
    page: 1,
    total: 2,
    more: false,
    lists: [
      {
        id: ofBeto.id,
        title: 'Mar',
        owner: { handle: 'beto', name: 'Beto' },
        films: 1,
        ranked: true,
        followed: true,
      },
      {
        id: ofCaio.id,
        title: 'Faróis',
        owner: { handle: 'caio', name: 'Caio' },
        films: 2,
        ranked: false,
        followed: false,
      },
    ],
  })
  const short = await fixture.ok(
    listsWithFilm({ film: FILM, viewer: null, pageSize: 1 }),
  )
  expect(short).toMatchObject({ total: 2, more: true })
  expect(short.lists.map((list) => list.followed)).toEqual([false])
  const second = await fixture.ok(
    listsWithFilm({ film: FILM, viewer: null, pageSize: 1, page: 2 }),
  )
  expect(second).toMatchObject({ page: 2, more: false })
  expect(second.lists).toHaveLength(1)
})

test('a closed Perfil, a Bloqueio and an Oculto keep a Lista out', async () => {
  const fixture = useFixture()
  const { ana, beto, caio, dani } = await four(fixture)
  for (const who of [beto, caio, dani])
    await fixture.ok(
      listCreate({ title: `De ${who.person}`, items: [{ film: FILM }] }),
      {},
      who.as,
    )
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )
  await fixture.ok(block({ handle: 'ana' }), {}, caio.as)
  const path = `people/${ana.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(profileHide({ handle: 'dani', reason: 'spam' }), {}, ana.as)

  const owners = async (viewer: string | null) =>
    (await fixture.ok(listsWithFilm({ film: FILM, viewer }))).lists.map(
      (list) => list.owner.handle,
    )

  // An admin passes the Oculto, never the closed Perfil or the Bloqueio.
  expect(await owners('ana')).toEqual(['dani'])
  expect(await owners(null)).toEqual(['caio'])
  expect(await owners('beto')).toEqual(['beto', 'caio'])
  const unknown = await fixture.ok(
    listsWithFilm({ film: 'tt0000001', viewer: null }),
  )
  expect(unknown).toMatchObject({ title: null, total: 0, lists: [] })
})

// Nos Favoritos de:
test('names who has the film among the Favoritos, Amigos and Todos', async () => {
  const fixture = useFixture()
  const { ana, beto, caio, dani } = await four(fixture)
  await favorite(fixture, beto, [OTHER, FILM])
  await favorite(fixture, caio, [FILM])
  await favorite(fixture, dani, [OTHER])
  // A Pessoa without her own Conta has no Perfil: her Favoritos stay hers.
  await fixture.ok(favoritesSet({ person: 'iara', films: [FILM] }))

  expect(await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' }))).toEqual({
    film: FILM,
    total: 2,
    friends: [{ handle: 'beto', name: 'Beto' }],
    everyone: [
      { handle: 'beto', name: 'Beto' },
      { handle: 'caio', name: 'Caio' },
    ],
  })
  expect(await fixture.ok(favoritedBy({ film: FILM, viewer: null }))).toEqual({
    film: FILM,
    total: 2,
    friends: [],
    everyone: [
      { handle: 'beto', name: 'Beto' },
      { handle: 'caio', name: 'Caio' },
    ],
  })

  await favorite(fixture, caio, [])
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 0, everyone: [] })
  // She still sees herself.
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'beto' })),
  ).toMatchObject({ total: 1, everyone: [{ handle: 'beto', name: 'Beto' }] })
  void ana
})

test('a Bloqueio hides her Favoritos, and the reload brings the files in', async () => {
  const fixture = useFixture()
  const { ana, beto } = await four(fixture)
  await favorite(fixture, beto, [FILM])
  const db = new DatabaseSync(fixture.database)
  db.exec('DELETE FROM favorites')
  db.close()
  await fixture.ok(reloadData)
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 1, friends: [{ handle: 'beto', name: 'Beto' }] })

  await fixture.ok(block({ handle: 'ana' }), {}, beto.as)

  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 0, friends: [], everyone: [] })
  void ana
})

// o Perfil:
test('shows her Favoritos in her order', async () => {
  const fixture = useFixture()
  const { beto } = await four(fixture)
  await favorite(fixture, beto, [OTHER, FILM])

  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: null }),
  )

  expect(profile.favorites.map((f) => f.film)).toEqual([OTHER, FILM])
  expect(profile.favorites[1]).toEqual({
    film: FILM,
    title: 'O Farol de Areia',
    year: 2012,
  })
})
