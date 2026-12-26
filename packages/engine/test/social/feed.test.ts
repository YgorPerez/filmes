import { AUTHOR, signUp } from '../data/accounts.ts'
import { expect, test, describe } from 'vite-plus/test'
import {
  block,
  comment,
  deleteMyAccount,
  exportMyData,
  favoritedBy,
  favoritesSet,
  feed,
  flag,
  follow,
  friendsWatched,
  heart,
  listCreate,
  listsWithFilm,
  personCreate,
  personRate,
  profileHide,
  profileWatched,
  publicComments,
  publicProfile,
  hasAccount,
  recommendSession,
  recordFeedback,
  reloadData,
  type RunOptions,
  setProfilePublic,
  setShowHistory,
  socialCounts,
  unfollow,
  watchedMark,
  watchedTarget,
  blocking,
  canSee,
  dismissFlag,
  flags,
  hide,
  history,
  historyWatch,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  unblock,
  unheart,
  unhide,
  joinSession,
  signIn,
  followers,
  following,
  rebuild,
  isPublic,
  type SocialItem,
  accountAccess,
  everyoneFollows,
  openEveryProfile,
  personKeepers,
  trimKeepers,
} from '../../src/index.ts'
import { watch, legacyEntry } from './watch.ts'
import {
  useFixture,
  type Fixture,
  onSqlite,
  FIXTURE_TODAY,
} from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

describe('feed', () => {
  const on = (day: string) => ({ FILMES_HOJE: day })

  const FILM = 'tt9000101'

  test('has the public watches of whom she follows, not the "só eu" ones nor those of whom she does not', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    const shown = await fixture.ok(
      watch(beto.person, {
        film: 'tt9000101',
        watched: '2026-11-18',
        rating: 9,
        text: 'O farol no fim.',
        spoiler: true,
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      watch(beto.person, { film: 'tt9000102', private: true }),
      {},
      beto.as,
    )
    await fixture.ok(watch(caio.person, { film: 'tt9000103' }), {}, caio.as)

    const page = await fixture.ok(feed({ viewer: 'ana' }))

    expect(page).toEqual({
      next: null,
      items: [
        {
          kind: 'watch',
          at: '2026-11-18',
          person: { handle: 'beto', name: 'Beto' },
          watch: {
            id: shown.id,
            film: 'tt9000101',
            title: shown.title,
            originalTitle: null,
            year: expect.any(Number),
            kind: 'film',
            day: '2026-11-18',
            recorded: '2026-11-20',
            // The Fonte's name can name a Sessão: the Feed never says it.
            source: { kind: 'app', name: '', session: null },
            rating: 9,
            text: 'O farol no fim.',
            spoiler: true,
            rewatch: false,
            target: shown.target,
          },
        },
      ],
    })
  })

  test('unfollowing empties it, and a Perfil closed later drops out', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    await fixture.ok(watch(beto.person, { film: 'tt9000101' }), {}, beto.as)
    await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)

    await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(
      setProfilePublic({ person: 'caio', public: false }),
      {},
      caio.as,
    )

    expect(await fixture.ok(feed({ viewer: 'ana' }))).toEqual({
      next: null,
      items: [],
    })
  })
  // Watched

  // Everything watched on the public side (#1677, map #1676): the Perfil's "Já viu", with the Sessão picks, through the
  // visibility rule and her switch. The Feed reads the Histórico since #1746 (above).

  /** A new Conta and her own Pessoa. */

  /** `ok`, or the error's code. */

  /** Ana follows Beto, who rated two films on Dar notas, saw a third without a Nota, and gave one public and one "só eu"
   * Nota on the film page (once Diário entries, #1744: in the Já viu like any watch). */
  const setUp = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [{ film: 'tt9000101', rating: 9 }],
      }),
      on('2026-11-10'),
      beto.as,
    )
    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [{ film: 'tt9000201', rating: 6 }],
        seen: ['tt9000301'],
      }),
      on('2026-11-12'),
      beto.as,
    )
    await fixture.ok(
      watch(beto.person, { film: 'tt9000401', rating: 8 }),
      {},
      beto.as,
    )
    await fixture.ok(
      watch(beto.person, { film: 'tt9000501', rating: 2, private: true }),
      {},
      beto.as,
    )
    return { ana, beto }
  }

  test('her switch off hides her whole Histórico, the Diário too; only her Conta turns it', async () => {
    const fixture = useFixture()
    const { ana, beto } = await setUp(fixture)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['beto'], count: 3 }),
      {},
      { owner: 'beto', account: null },
    )
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film: opened.films[0]!.id }),
      {},
      { owner: 'beto', account: null },
    )

    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
    expect(
      await fixture.run(
        setShowHistory({ person: 'lia', show: false }),
        {},
        ana.as,
      ),
    ).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason: 'not_self' } },
    })
    const off = await fixture.ok(
      setShowHistory({ person: 'beto', show: false }),
      {},
      beto.as,
    )

    expect(off).toEqual({ person: 'beto', show: false, new: true })
    expect(
      (await fixture.ok(feed({ viewer: 'ana' }))).items.map(
        (item) => item.kind,
      ),
    ).toEqual([])
    const page = await fixture.ok(
      profileWatched({ handle: 'beto', viewer: 'ana' }),
    )
    expect(page).toEqual({ films: [], total: 0, next: null })
    const own = await fixture.ok(
      publicProfile({ handle: 'beto', viewer: 'beto' }),
    )
    expect(own.showHistory).toBe(false)
    expect(own.counts.watched).toBeGreaterThan(0)
    expect(own.counts.history).toBeGreaterThan(0)
    expect(
      (await fixture.ok(publicProfile({ handle: 'beto', viewer: 'ana' })))
        .counts,
    ).toMatchObject({ watched: 0, history: 0, shows: 0 })

    await fixture.ok(
      setShowHistory({ person: 'beto', show: true }),
      {},
      beto.as,
    )
    expect(
      (await fixture.ok(feed({ viewer: 'ana' }))).items.length,
    ).toBeGreaterThan(1)
  })
  // Watched reactions

  // Curtidas and comments on a watched mark (#1678, map #1676): one target
  // per Pessoa and film, `seen:<slug>.<film>`, valid while the film is in her
  // Perfil's "Já viu". A new Nota keeps the reactions; the switch off hides
  // them and they come back with it. Denúncia and Oculto, the account
  // deletion and "Baixar meus dados" take the new target like a Diário
  // entry's.

  /** A new Conta and her own Pessoa. */

  /** `ok`, or the error's code and, when it has one, its reason. */
  const watchedReactionsCodeOf = async (
    outcome: ReturnType<Fixture['run']>,
  ) => {
    const done = await outcome
    if (done.exitCode === 0) return 'ok'
    const { code, reason } = done.output.error
    return reason === undefined ? code : `${code}/${reason}`
  }

  /** Beto rated tt9000101 and tt9000201 on Dar notas and wrote a public
   * Diário entry of tt9000401; Ana follows him, Carla is an admin. */
  const watchedReactionsSetUp = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const path = `people/${carla.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [
          { film: 'tt9000101', rating: 9 },
          { film: 'tt9000201', rating: 6 },
        ],
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      watch(beto.person, { film: 'tt9000401', rating: 8 }),
      {},
      beto.as,
    )
    return { ana, beto, carla }
  }

  const MARK = watchedTarget('beto', 'tt9000101')

  test('the target names the Pessoa and the film', () => {
    expect(MARK).toBe('seen:beto.tt9000101')
  })

  test('a new Nota keeps the reactions; the switch off hides them until it is back', async () => {
    const fixture = useFixture()
    const { ana, beto } = await watchedReactionsSetUp(fixture)
    await fixture.ok(heart({ target: MARK }), {}, ana.as)
    await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)

    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [{ film: 'tt9000101', rating: 4 }],
      }),
      { FILMES_HOJE: '2026-11-25' },
      beto.as,
    )
    expect(
      await fixture.ok(
        watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
      ),
    ).toMatchObject({
      rating: 4,
      hearts: 1,
      comments: 1,
    })

    await fixture.ok(
      setShowHistory({ person: 'beto', show: false }),
      {},
      beto.as,
    )
    const hidden = [
      () =>
        fixture.run(
          heart({ target: watchedTarget('beto', 'tt9000201') }),
          {},
          ana.as,
        ),
      () => fixture.run(comment({ target: MARK, text: 'De novo' }), {}, ana.as),
      () => fixture.run(socialCounts({ targets: [MARK], viewer: 'ana' })),
      () => fixture.run(publicComments({ target: MARK, viewer: 'ana' })),
      () =>
        fixture.run(
          watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
        ),
    ]
    for (const outcome of hidden)
      expect(await watchedReactionsCodeOf(outcome())).toBe('not_found')
    // Stored, for his eyes only.
    expect(
      await fixture.ok(socialCounts({ targets: [MARK], viewer: 'beto' })),
    ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: false }])

    await fixture.ok(
      setShowHistory({ person: 'beto', show: true }),
      {},
      beto.as,
    )
    expect(
      await fixture.ok(socialCounts({ targets: [MARK], viewer: 'ana' })),
    ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: true }])
  })

  test('her Curtidas and comments on a watched mark go in her ZIP', async () => {
    const fixture = useFixture()
    const { ana } = await watchedReactionsSetUp(fixture)
    const said = await fixture.ok(
      comment({ target: MARK, text: 'Boa' }),
      {},
      ana.as,
    )
    await fixture.ok(heart({ target: MARK }), {}, ana.as)

    const result = await fixture.ok(exportMyData({ account: ana.account }))
    const members = unzipStored(result.content)

    expect(members.has(`comments/seen/beto.tt9000101/${said.id}.md`)).toBe(true)
    expect(new TextDecoder().decode(members.get('hearts/ana.md'))).toContain(
      MARK,
    )
  })

  test.skipIf(!onSqlite)(
    'deleting his account takes the reactions on his marks, and hers',
    async () => {
      const fixture = useFixture()
      const { ana, beto } = await watchedReactionsSetUp(fixture)
      await fixture.ok(heart({ target: MARK }), {}, ana.as)
      await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)
      await fixture.ok(flag({ target: MARK, reason: 'spam' }), {}, ana.as)

      await fixture.ok(deleteMyAccount({ confirm: 'beto' }), {}, beto.as)

      expect(fixture.docs.read('hearts/ana.md')).not.toContain(MARK)
      expect(fixture.docs.list('comments')).toEqual([])
      expect(fixture.docs.exists('moderation/flags/000001.md')).toBe(false)
    },
  )

  test('a followed Pessoa who closes her Perfil drops out, and nobody logged in has no friends', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(watch(beto.person, { film: FILM, rating: 7 }), {}, beto.as)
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

  /** A new Conta and her own Pessoa. */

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
    await fixture.ok(
      profileHide({ handle: 'dani', reason: 'spam' }),
      {},
      ana.as,
    )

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
    ).toMatchObject({
      total: 1,
      friends: [{ handle: 'beto', name: 'Beto' }],
    })

    await fixture.ok(block({ handle: 'ana' }), {}, beto.as)

    expect(
      await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
    ).toMatchObject({ total: 0, friends: [], everyone: [] })
    void ana
  })
})

describe('moderation', () => {
  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    if (done.exitCode === 0) return 'ok'
    const { code, reason } = done.output.error
    return reason === undefined ? code : `${code}/${reason}`
  }

  // Moderation

  // Moderação (#603, map #459): a Bloqueio works both ways and drops the
  // follows between the two; a Denúncia goes to the admins; an admin hides
  // an item (Oculto), which then shows to its author, with a notice, and to
  // the admins only.

  /** A new Conta and her own Pessoa. */

  /** A Conta whose Pessoa is an admin (`admin: true` in her file). */
  const signUpAdmin = async (fixture: Fixture, sub: string, name: string) => {
    const user = await signUp(fixture, sub, name)
    const path = `people/${user.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    return user
  }

  describe('block', () => {
    test('unblock lets them see each other again, without the old follows', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      await signUp(fixture, 'beto', 'Beto')
      await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
      await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

      const again = await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
      const undone = await fixture.ok(unblock({ handle: 'beto' }), {}, ana.as)
      const twice = await fixture.ok(unblock({ handle: 'beto' }), {}, ana.as)

      expect(again.new).toBe(false)
      expect(undone).toEqual({ handle: 'beto', blocked: false, new: true })
      expect(twice.new).toBe(false)
      expect(
        (await fixture.ok(publicProfile({ handle: 'ana', viewer: 'beto' })))
          .counts,
      ).toMatchObject({
        followers: 0,
        following: 0,
      })
    })
  })

  test('a non-admin cannot list or decide the Denúncias', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    expect(await codeOf(fixture.run(flags({}), {}, ana.as))).toBe(
      'invalid_usage/not_admin',
    )
    expect(await codeOf(fixture.run(flags({})))).toBe(
      'invalid_usage/no_account',
    )
    expect(
      await codeOf(fixture.run(dismissFlag({ id: '000001' }), {}, ana.as)),
    ).toBe('invalid_usage/not_admin')
    expect(
      await codeOf(
        fixture.run(profileHide({ handle: 'ana', reason: 'x' }), {}, ana.as),
      ),
    ).toBe('invalid_usage/not_admin')
  })

  test('a copyright notice is a Denúncia reason the admins read back', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const vera = await signUpAdmin(fixture, 'vera', 'Vera')

    await fixture.ok(
      flag({
        target: 'profile:ana',
        reason: 'copyright',
        text: 'Copiou a minha resenha',
      }),
      {},
      beto.as,
    )

    expect(await fixture.ok(flags({}), {}, vera.as)).toMatchObject([
      {
        target: 'profile:ana',
        reason: 'copyright',
        text: 'Copiou a minha resenha',
      },
    ])
  })

  test('an admin sees an Oculto item, but not a private one', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    await signUpAdmin(fixture, 'vera', 'Vera')
    const item = { owner: 'ana', visibility: 'public', hidden: true } as const

    expect(await fixture.ok(canSee('vera', item))).toBe(true)
    expect(await fixture.ok(canSee('beto', item))).toBe(false)
    expect(
      await fixture.ok(canSee('vera', { ...item, visibility: 'private' })),
    ).toBe(false)
  })

  test('a watch in the Histórico, a Lista and a comment are reported and hidden', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const vera = await signUpAdmin(fixture, 'vera', 'Vera')
    const entry = await fixture.ok(
      watch(ana.person, { film: 'tt9000101', rating: 9, text: 'O farol.' }),
      {},
      ana.as,
    )
    const list = await fixture.ok(
      listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
      {},
      ana.as,
    )
    const review = entry.target
    const said = await fixture.ok(
      comment({ target: review, text: 'Spam' }),
      {},
      beto.as,
    )
    const targets = [review, `list:${list.id}`, `comment:${said.id}`]
    for (const target of targets)
      await fixture.ok(flag({ target, reason: 'spam' }), {}, carla.as)
    expect(
      (await fixture.ok(flags({}), {}, vera.as)).map((f) => [
        f.target,
        f.owner,
      ]),
    ).toEqual([
      [review, 'ana'],
      [`list:${list.id}`, 'ana'],
      [`comment:${said.id}`, 'beto'],
    ])

    for (const target of targets)
      await fixture.ok(hide({ target, reason: 'spam' }), {}, vera.as)

    expect(await fixture.ok(flags({}), {}, vera.as)).toEqual([])
    const notice = { on: FIXTURE_TODAY, reason: 'spam' }
    // Gone for the others.
    expect(
      await codeOf(
        fixture.run(
          historyWatch({ person: 'ana', id: entry.id, viewer: 'carla' }),
        ),
      ),
    ).toBe('not_found')
    expect(
      (await fixture.ok(history({ person: 'ana', viewer: 'carla' }))).total,
    ).toBe(0)
    expect(
      await codeOf(fixture.run(listGet({ id: list.id, viewer: 'carla' }))),
    ).toBe('not_found')
    expect(
      (await fixture.ok(listsOf({ handle: 'ana', viewer: 'carla' }))).lists,
    ).toEqual([])
    expect(
      (await fixture.ok(publicComments({ target: review, viewer: 'ana' })))
        .comments,
    ).toEqual([])
    // Its author and the admins still see it, with the notice.
    for (const viewer of ['ana', 'vera']) {
      expect(
        await fixture.ok(historyWatch({ person: 'ana', id: entry.id, viewer })),
      ).toMatchObject({
        id: entry.id,
        hidden: notice,
      })
      expect(await fixture.ok(listGet({ id: list.id, viewer }))).toMatchObject({
        id: list.id,
        hidden: notice,
      })
    }
    // Shown again, the entry has no notice; the comment on it is still
    // hidden from the others.
    await fixture.ok(unhide({ target: review }), {}, vera.as)
    expect(
      await fixture.ok(
        historyWatch({ person: 'ana', id: entry.id, viewer: 'carla' }),
      ),
    ).not.toHaveProperty('hidden')
    expect(
      (await fixture.ok(publicComments({ target: review, viewer: 'carla' })))
        .comments,
    ).toEqual([])
    for (const viewer of ['beto', 'vera'])
      expect(
        (await fixture.ok(publicComments({ target: review, viewer }))).comments,
      ).toMatchObject([{ id: said.id, hidden: notice }])
    // Her own item is not hers to report.
    expect(
      await codeOf(
        fixture.run(flag({ target: review, reason: 'spam' }), {}, ana.as),
      ),
    ).toBe('invalid_usage/self_flag')
  })

  describe('blocking', () => {
    test('gives the Pessoas she blocks, by name, since when', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      await signUp(fixture, 'beto', 'Beto')
      await signUp(fixture, 'carla', 'Carla')
      expect(await fixture.ok(blocking, {}, ana.as)).toEqual([])

      await fixture.ok(block({ handle: 'carla' }), {}, ana.as)
      await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

      expect(await fixture.ok(blocking, {}, ana.as)).toEqual([
        { handle: 'beto', name: 'Beto', since: FIXTURE_TODAY },
        { handle: 'carla', name: 'Carla', since: FIXTURE_TODAY },
      ])
      expect(await codeOf(fixture.run(blocking))).toBe(
        'invalid_usage/no_account',
      )
    })
  })

  // Hearts comments

  // Curtidas and Comentários públicos (#601, map #459): a Pessoa with her own
  // Conta hearts and comments on a public entry of the Diário or a public
  // Lista she sees. Hearting twice is one Curtida; what is private, gone or
  // unseen is `not_found`; the comment's author or the item's author takes a
  // comment out; the counts go through the Visibilidade, and the derived
  // tables follow each write, the reload and the rebuild.

  /** A new Conta and her own Pessoa. */

  /** `ok`, or the error's code and, when it has one, its reason. */
  const failure = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    if (done.exitCode === 0) return 'ok'
    const { code, reason } = done.output.error
    return reason === undefined ? code : `${code}/${reason}`
  }

  const rows = (database: string, sql: string) => {
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      return db
        .prepare(sql)
        .all()
        .map((row) => ({ ...row }))
    } finally {
      db.close()
    }
  }

  /** Ana's public watch that was a Diário entry (#1744: it keeps the
   * entry's target), her public Lista, and Beto and Carla to react. */
  const scene = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    legacyEntry(fixture.docs, ana.person, '2026-11-20-1', {
      film: 'tt9000101',
      watched: '2026-11-20',
      rating: 9,
      writeup: 'O farol no fim.',
    })
    legacyEntry(fixture.docs, ana.person, '2026-11-20-2', {
      film: 'tt9000102',
      watched: '2026-11-20',
      private: true,
    })
    await fixture.ok(reloadData)
    const entry = { id: '2026-11-20-1' }
    const list = await fixture.ok(
      listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
      {},
      ana.as,
    )
    return {
      ana,
      beto,
      carla,
      review: `diary:${entry.id}`,
      entryId: entry.id,
      list: `list:${list.id}`,
    }
  }

  // hearts:
  test('a heart is idempotent, counted, and undone', async () => {
    const fixture = useFixture()
    const { beto, carla, review, list } = await scene(fixture)

    const first = await fixture.ok(heart({ target: review }), {}, beto.as)
    const again = await fixture.ok(heart({ target: review }), {}, beto.as)
    await fixture.ok(heart({ target: review }), {}, carla.as)
    await fixture.ok(heart({ target: list }), {}, beto.as)

    expect(first).toEqual({ target: review, hearted: true, new: true })
    expect(again).toEqual({ target: review, hearted: true, new: false })
    expect(fixture.docs.read('hearts/beto.md')).toContain(review)
    expect(
      await fixture.ok(
        socialCounts({ targets: [review, list], viewer: 'beto' }),
      ),
    ).toEqual([
      { target: review, hearts: 2, comments: 0, hearted: true },
      { target: list, hearts: 1, comments: 0, hearted: true },
    ])
    expect(
      await fixture.ok(socialCounts({ targets: [review], viewer: null })),
    ).toEqual([{ target: review, hearts: 2, comments: 0, hearted: false }])

    const undone = await fixture.ok(unheart({ target: review }), {}, beto.as)
    const twice = await fixture.ok(unheart({ target: review }), {}, beto.as)

    expect(undone).toEqual({ target: review, hearted: false, new: true })
    expect(twice.new).toBe(false)
    expect(
      rows(
        fixture.database,
        'SELECT person, target, since FROM hearts ORDER BY person, target',
      ),
    ).toEqual([
      { person: 'beto', target: list, since: FIXTURE_TODAY },
      { person: 'carla', target: review, since: FIXTURE_TODAY },
    ])
  })

  describe('the derived tables', () => {
    test('a broken document is invalid data', async () => {
      const fixture = useFixture()
      const { review, entryId } = await scene(fixture)
      for (const [path, text] of [
        ['hearts/beto.md', 'hearts: diary'],
        ['hearts/beto.md', `hearts: [{target: '${review}'}]`],
        [`comments/diary/${entryId}/2026-11-20-1.md`, 'author: beto'],
      ] as const) {
        fixture.docs.write(path, `---\n${text}\n---\n`)
        expect(await failure(fixture.run(reloadData))).toBe('invalid_data')
        fixture.docs.remove(path)
      }
      fixture.docs.write('hearts/beto.md', '---\nnote: nada\n---\n')
      expect(await failure(fixture.run(reloadData))).toBe('ok')
    })
  })
  // Lists

  // The Listas (#595, map #459): a Pessoa's own collections of films, ranked
  // or not, with a note per film, public or only hers. They are documents
  // `lists/<owner>/<id>.md` and rows of `film_lists` and `film_list_items`
  // for the Feed; every read goes through the visibility rule, and a Lista
  // someone may not see is `not_found`, as one that does not exist.

  /** A new Conta and her own Pessoa. */

  /** `ok`, or the error's code. */
  const listsCodeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  /** The rows of the derived database. */
  const listsRows = (fixture: Fixture, sql: string) => {
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    try {
      return db.prepare(sql).all()
    } finally {
      db.close()
    }
  }

  const TERROR = {
    title: 'Os melhores de terror',
    description: 'Pra ver de luz apagada',
    ranked: true,
    items: [
      { film: 'tt9000101', note: 'o primeiro que me assustou' },
      { film: 'tt9000102' },
      { film: 'tt9000103' },
    ],
  }

  test('is deleted by her, and another Conta neither edits nor deletes it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

    expect(
      await listsCodeOf(
        fixture.run(listEdit({ id: list.id, title: 'minha' }), {}, beto.as),
      ),
    ).toBe('not_found')
    expect(
      await listsCodeOf(fixture.run(listDelete({ id: list.id }), {}, beto.as)),
    ).toBe('not_found')

    expect(await fixture.ok(listDelete({ id: list.id }), {}, ana.as)).toEqual({
      id: list.id,
    })
    expect(fixture.docs.exists(`lists/ana/${list.id}.md`)).toBe(false)
    expect(
      await listsCodeOf(fixture.run(listGet({ id: list.id, viewer: 'ana' }))),
    ).toBe('not_found')
    expect(
      listsRows(fixture, `SELECT id FROM film_lists`).map((r) => r['id']),
    ).toEqual([])
  })
})

describe('profile', () => {
  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  const handles = (page: { people: readonly { handle: string }[] }) =>
    page.people.map((p) => p.handle)

  test('another Conta sees it too, though it keeps none of her', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')

    const profile = await fixture.ok(
      publicProfile({ handle: 'ana', viewer: beto.person }),
      {},
      beto.as,
    )

    expect(profile.name).toBe('Ana')
  })

  test('a guest, a kid, a Pessoa without a Conta and an unknown handle are not found', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    // A kid is a Pessoa her parent's Conta creates and keeps.
    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
      {},
      ana.as,
    )
    const guest = await fixture.ok(
      joinSession({ session: opened.session.id, name: 'Marina' }),
    )

    // Bruno is a Pessoa of the fixture with no Conta.
    for (const handle of ['lia', guest.person, 'bruno', 'ninguem', '../ana'])
      expect(
        await codeOf(
          fixture.run(publicProfile({ handle, viewer: 'ana' }), {}, ana.as),
        ),
      ).toBe('not_found')
  })

  test('her follows open to herself also without a Conta, so only `hasAccount` tells', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')

    expect(await fixture.ok(hasAccount('ana'))).toBe(true)
    expect(await fixture.ok(hasAccount('bruno'))).toBe(false)
    expect(
      await fixture.ok(following({ handle: 'bruno', viewer: 'bruno' })),
    ).toMatchObject({ total: 0 })
  })

  test('only her own Conta turns it on or off, not a keeper', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)

    const outcome = await fixture.run(
      setProfilePublic({ person: 'lia', public: false }),
      {},
      ana.as,
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason: 'not_self' } },
    })
  })

  // "Como os outros me veem" (#1683, map #1676): her own Perfil read as one
  // of her followers, a flag on the Visibilidade and never another Pessoa.
  test('as a follower, she sees only what her followers see', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      watch(ana.person, { film: 'tt9000101', watched: null }),
      {},
      ana.as,
    )
    await fixture.ok(
      watch(ana.person, { film: 'tt9000102', watched: null, private: true }),
      {},
      ana.as,
    )
    await fixture.ok(
      listCreate({ title: 'Minha', visibility: 'private' }),
      {},
      ana.as,
    )
    const asFollower = { handle: 'ana', viewer: 'ana', as: 'follower' } as const

    const own = await fixture.ok(
      publicProfile({ handle: 'ana', viewer: 'ana' }),
      {},
      ana.as,
    )
    const followed = await fixture.ok(publicProfile(asFollower), {}, ana.as)
    const watches = await fixture.ok(
      history({ person: 'ana', viewer: 'ana', as: 'follower' }),
      {},
      ana.as,
    )
    const lists = await fixture.ok(listsOf(asFollower), {}, ana.as)

    expect(own.counts).toMatchObject({ history: 2, lists: 1 })
    expect(followed.counts).toMatchObject({ history: 1, lists: 0 })
    expect(watches.items.map((w) => w.film)).toEqual(['tt9000101'])
    expect(lists.lists).toEqual([])
  })

  // Follows

  // Seguir (#597, map #459): a Pessoa with her own Conta follows a public
  // Perfil, one way and with no approval, and stops. Who follows whom is read
  // through the visibility rule: a closed Perfil drops out of every list and
  // count, except for her.

  /** A new Conta and her own Pessoa. */

  /** `ok`, or the error's code. */

  /** The handles of a page of followers or following. */

  /** users.sqlite as the fixture's engine finds it: beside the database on
   * the git store. */
  const users = (fixture: Fixture) =>
    fixture.vars['FILMES_USERS_DB'] ?? join(fixture.root, 'filmes-users.sqlite')

  /** The rows of the derived `follows` table. */
  const followRows = (database: string) => {
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      return db
        .prepare(
          'SELECT follower, followed, since FROM follows ORDER BY follower, followed',
        )
        .all()
        .map((row) => ({ ...row }))
    } finally {
      db.close()
    }
  }

  test('a follow written with no database is loaded by the reload and a rebuild', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    // With no database, only her document is written.
    await fixture.ok(
      follow({ handle: 'beto' }),
      {
        FILMES_BANCO: join(fixture.root, 'none.sqlite'),
        FILMES_USERS_DB: users(fixture),
      },
      ana.as,
    )
    expect(followRows(fixture.database)).toEqual([])

    await fixture.ok(reloadData)
    const fresh = join(fixture.root, 'fresh.sqlite')
    await fixture.ok(rebuild, { FILMES_BANCO: fresh })

    const row = { follower: 'ana', followed: 'beto', since: FIXTURE_TODAY }
    expect(followRows(fixture.database)).toEqual([row])
    expect(followRows(fresh)).toEqual([row])
  })

  // Visibility

  // The social visibility rule (#591, ADR 0012): `canSee(viewer, item)`, the
  // one predicate every social read asks. Its author sees an item always;
  // anyone else only when the author is public, the item is public and it is
  // not Oculto.

  const visibilitySignUp = async (
    fixture: Fixture,
    sub: string,
    name: string,
  ) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return { account: result.account, owner: result.login.person }
  }

  const item = (over: Partial<SocialItem> = {}): SocialItem => ({
    owner: 'ana',
    visibility: 'public',
    hidden: false,
    ...over,
  })

  describe('canSee', () => {
    test('a private or Oculto item is seen by its author alone', async () => {
      const fixture = useFixture()
      await visibilitySignUp(fixture, 'ana', 'Ana')
      const own = [item({ visibility: 'private' }), item({ hidden: true })]

      for (const it of own) {
        expect(await fixture.ok(canSee('beto', it))).toBe(false)
        expect(await fixture.ok(canSee(null, it))).toBe(false)
        expect(await fixture.ok(canSee('ana', it))).toBe(true)
      }
    })

    test('nothing of a closed Perfil is seen by others, even what is public', async () => {
      const fixture = useFixture()
      const ana = await visibilitySignUp(fixture, 'ana', 'Ana')
      await fixture.ok(
        setProfilePublic({ person: 'ana', public: false }),
        {},
        ana,
      )

      expect(await fixture.ok(isPublic('ana'))).toBe(false)
      expect(await fixture.ok(canSee('beto', item()))).toBe(false)
      expect(await fixture.ok(canSee('ana', item()))).toBe(true)
    })
  })

  // Everyone

  // The one-off of map #1151 (#1152): every Perfil public, everyone follows everyone, and one Conta's keepers trimmed. Each
  // part counts first, writes only with `apply`, and finds nothing to do the second time.

  /** A Conta: a new Pessoa, or the fixture's Pessoa with that e-mail. */

  describe('every Perfil public', () => {
    test('the dry run counts the closed Perfis and opens none', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      await signUp(fixture, 'beto', 'Beto')
      await fixture.ok(
        setProfilePublic({ person: 'ana', public: false }),
        {},
        ana.as,
      )
      const changes = fixture.trackChanges()

      const counted = await fixture.ok(openEveryProfile())

      expect(counted).toEqual({ applied: false, profiles: 2, closed: 1 })
      expect(changes()).toEqual([])
      expect(fixture.docs.read('people/ana.md')).toContain('public: false')
    })
  })

  describe('everyone follows everyone', () => {
    test('the apply adds what is missing in one commit, keeps a `since` and skips a Bloqueio', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      await signUp(fixture, 'beto', 'Beto')
      const carla = await signUp(fixture, 'carla', 'Carla')
      await signUp(fixture, 'dani', 'Dani')
      await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
      await fixture.ok(block({ handle: 'dani' }), {}, carla.as)
      const changes = fixture.trackChanges()
      const later = { FILMES_HOJE: '2026-12-01' }

      const done = await fixture.ok(everyoneFollows({ apply: true }), later)
      const again = await fixture.ok(everyoneFollows({ apply: true }), later)

      expect(done).toEqual({
        applied: true,
        profiles: 4,
        pairs: 10,
        blocked: 2,
        existing: 1,
        added: 9,
        documents: 4,
      })
      expect(again).toMatchObject({ existing: 10, added: 0, documents: 0 })
      expect(changes()).toHaveLength(1)
      expect(changes()[0]?.message).toBe('ops: todos seguem todos (#1152)')
      // The follow she had keeps its day; the new ones are of the day it ran.
      const anaFollows = await fixture.ok(
        following({ handle: 'ana', viewer: 'ana' }),
        later,
      )
      expect(
        anaFollows.people.map(({ handle, since }) => ({ handle, since })),
      ).toEqual([
        { handle: 'carla', since: '2026-12-01' },
        { handle: 'dani', since: '2026-12-01' },
        { handle: 'beto', since: FIXTURE_TODAY },
      ])
      // The derived table has them: the lists read it.
      expect(
        handles(
          await fixture.ok(followers({ handle: 'beto', viewer: 'beto' })),
        ),
      ).toEqual(['carla', 'dani', 'ana'])
      // The blocked pair follows neither way.
      expect(fixture.docs.read('follows/carla.md')).not.toContain('dani')
      expect(fixture.docs.read('follows/dani.md')).not.toContain('carla')
    })
  })

  describe("trimming one Conta's keepers", () => {
    /** Bruno and Vera, Donos of before sign-up, each keep every Pessoa of the fixture; Iara claims her own, and Bruno alone
     * keeps Caio, whom he creates. Iara and Teo are in the fixture's Casa do Bruno; Vera, Quim, Rosa and Caio are in none. */
    const brunoKeepsAll = async (fixture: Fixture) => {
      const bruno = await signUp(fixture, 'bruno', 'Bruno')
      const vera = await signUp(fixture, 'vera', 'Vera')
      const iara = await signUp(fixture, 'iara', 'Iara')
      await fixture.ok(
        personCreate({
          name: 'Caio',
          author: { name: 'Teste', email: 'teste@example.org' },
        }),
        {},
        bruno.as,
      )
      const kept = (await fixture.ok(accountAccess(bruno.account))).filter(
        (access) => access.role === 'keeper',
      )
      return { bruno, iara, vera, kept }
    }

    test('the apply drops only who is outside his Casas and has another Conta', async () => {
      const fixture = useFixture()
      const { bruno, iara, vera } = await brunoKeepsAll(fixture)

      const done = await fixture.ok(
        trimKeepers({ account: 'bruno', apply: true }),
      )
      const again = await fixture.ok(
        trimKeepers({ account: 'bruno', apply: true }),
      )

      expect(done).toMatchObject({ applied: true, dropped: 3 })
      expect(again).toEqual({
        applied: true,
        kept: 3,
        inHousehold: 2,
        onlyAccess: 1,
        dropped: 0,
      })
      const left = (await fixture.ok(accountAccess(bruno.account))).map(
        (access) => access.person,
      )
      // Vera has her own Conta and is in no Casa of his: he lets go. So he
      // does of Quim and Rosa, whom Vera keeps too.
      expect(await fixture.ok(personKeepers('vera'), {}, vera.as)).toEqual([])
      expect(
        (await fixture.ok(accountAccess(vera.account))).map((a) => a.person),
      ).toEqual(expect.arrayContaining(['quim', 'rosa']))
      // Iara has her own Conta too, but is in his Casa: he stays her keeper.
      expect(await fixture.ok(personKeepers('iara'), {}, iara.as)).toEqual([
        { person: 'bruno', name: 'Bruno' },
        { person: 'vera', name: 'Vera' },
      ])
      // Nobody else looks after Caio: he is not left without Acesso. Teo is
      // in the Casa.
      expect(left.toSorted()).toEqual(['bruno', 'caio', 'iara', 'teo'])
    })
  })
})
