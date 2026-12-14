// "Excluir minha conta" (#606, LGPD art. 18, research #590): a Conta
// deletes herself. Her own Pessoa, the Pessoas only she keeps and the
// Sessions only they were in go at once; in a Session another Conta sees,
// each of them becomes "Pessoa excluída", without her reactions and votes.
// The Conta, its Acessos and the `changes` she wrote go from users.sqlite,
// and a row in `erasures` lets a restored copy forget her again. Only the
// sqlite store deletes: the git store keeps every commit, so it refuses.

import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  accountDeletion,
  billboard,
  block,
  castVotes,
  computePredictions,
  comment,
  dismissFlag,
  flag,
  follow,
  followers,
  heart,
  hide,
  listCreate,
  profileHide,
  importTrakt,
  deleteMyAccount,
  personCreate,
  personView,
  readSession,
  recommendSession,
  recordFeedback,
  reloadData,
  signIn,
  parseYaml,
  yamlToJson,
  type RunOptions,
} from '../../src/index.ts'
import { legacyEntry, watch } from '../social/watch.ts'
import { doc, onSqlite, ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, person: result.login.person }
}

const traktZip = () =>
  zipOf(
    ['ratings-movies.json', 'watched-history-1.json'].map(
      (name) =>
        [
          `trakt-export/${name}`,
          readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
        ] as const,
    ),
  )

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** Ana with Caio, whom only she keeps, and a Session of the two; Beto
 * with a told Session where Ana was, with her Nota, comment and Voto. */
const world = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const as: RunOptions = { account: ana.account }
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, as)
  const own = await fixture.ok(
    recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
    {},
    as,
  )
  const beto = await signUp(fixture, 'beto', 'Beto')
  // Beto's Session with Ana, as a Dono of before sign-up would name her.
  const shared = await fixture.ok(
    recommendSession({ attendees: ['beto', 'ana'], count: 3 }),
    {},
    { owner: 'beto', account: null },
  )
  const id = shared.session.id
  const films = shared.films.map((f) => f.id)
  await fixture.ok(
    castVotes({
      session: id,
      person: 'ana',
      version: 1,
      votes: [{ film: films[0]!, vote: 'yes' }],
    }),
  )
  await fixture.ok(
    recordFeedback({
      session: id,
      film: films[0]!,
      ratings: ['beto=4', 'ana=5'],
      comments: ['ana=Ana adorou a trilha', 'beto=bom'],
    }),
    {},
    { owner: 'beto', account: null },
  )
  return { ana, as, beto, own: own.session.id, shared: id }
}

const frontOf = (text: string) =>
  yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as Record<
    string,
    any
  >

const rows = (database: string, sql: string, ...params: string[]) => {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    return db.prepare(sql).all(...params)
  } finally {
    db.close()
  }
}

/** Every row of the derived database about one of the Pessoas. */
const derivedRowsOf = (database: string, slugs: readonly string[]) => {
  const tables = rows(
    database,
    "SELECT m.name AS t FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'pessoa'",
  ).map((r) => String(r['t']))
  const marks = slugs.map(() => '?').join(', ')
  return [
    ...tables.flatMap((t) =>
      rows(database, `SELECT * FROM ${t} WHERE pessoa IN (${marks})`, ...slugs),
    ),
    ...rows(
      database,
      `SELECT * FROM pessoas WHERE slug IN (${marks})`,
      ...slugs,
    ),
  ]
}

// deleteMyAccount:
test.skipIf(!onSqlite)('says what goes before she confirms', async () => {
  const fixture = useFixture()
  const { as } = await world(fixture)

  expect(await fixture.ok(accountDeletion, {}, as)).toEqual({
    handle: 'ana',
    people: ['Caio'],
    backupsUntil: '2026-12-20',
  })
})

test.skipIf(!onSqlite)(
  'nothing of hers is readable after, and Beto’s Session shows "Pessoa excluída"',
  async () => {
    const fixture = useFixture()
    const { as, own, shared } = await world(fixture)
    await fixture.ok(
      importTrakt({
        person: 'ana',
        original: 'trakt.zip',
        content: traktZip(),
        author: AUTHOR,
      }),
      {},
      as,
    )
    expect(fixture.docs.exists('imports/ana')).toBe(true)

    const result = await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    expect(result).toEqual({
      people: ['ana', 'caio'],
      erasedSessions: [own],
      anonymisedSessions: [shared],
      backupsUntil: '2026-12-20',
    })
    const all: RunOptions = { account: null }
    for (const person of ['ana', 'caio'])
      expect(await codeOf(fixture.run(personView(person), {}, all))).toBe(
        'unknown_person',
      )
    expect(fixture.docs.exists('people/ana.md')).toBe(false)
    expect(fixture.docs.exists('imports/ana')).toBe(false)
    expect(await codeOf(fixture.run(readSession(own), {}, all))).toBe(
      'unknown_session',
    )
    expect(fixture.docs.exists(doc('sessions', `${own}.md`))).toBe(false)

    // Beto's Session opens, with her as "Pessoa excluída", and without her
    // Nota, comment and Voto.
    const betoAs: RunOptions = {
      account: (await signUp(fixture, 'beto', 'Beto')).account,
    }
    const board = await fixture.ok(billboard({ session: shared }), {}, betoAs)
    expect(board.billboard.attendees.map((p) => p.name)).toEqual([
      'Beto',
      'Pessoa excluída',
    ])
    const text = fixture.docs.read(doc('sessions', `${shared}.md`))
    expect(text).not.toMatch(/\bana\b|\bAna\b/u)
    const front = frontOf(text)
    expect(front.attendees).toEqual(['beto', 'pessoa-excluida'])
    expect(
      front.feedback.reactions.map((r: { person: string }) => r.person),
    ).toEqual(['beto'])
    expect(JSON.stringify(front)).not.toContain('"vote":')
  },
)

test.skipIf(!onSqlite)(
  'the Conta, her Acessos and her trail leave users.sqlite',
  async () => {
    const fixture = useFixture()
    const { ana, as } = await world(fixture)

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    const users = fixture.usersDb
    expect(
      rows(users, 'SELECT * FROM accounts WHERE id = ?', ana.account),
    ).toEqual([])
    expect(
      rows(
        users,
        "SELECT * FROM person_access WHERE person IN ('ana', 'caio')",
      ),
    ).toEqual([])
    expect(
      rows(
        users,
        "SELECT * FROM changes WHERE author_email = 'ana@example.org' OR author_name = 'Ana'",
      ),
    ).toEqual([])
    expect(
      rows(
        users,
        "SELECT * FROM documents WHERE path LIKE 'people/ana%' OR path LIKE 'people/caio%'",
      ),
    ).toEqual([])
    expect(
      rows(users, 'SELECT message FROM changes ORDER BY id DESC LIMIT 1'),
    ).toEqual([{ message: 'conta excluída' }])
    expect(
      rows(users, 'SELECT COUNT(*) AS n FROM erasures')[0]?.['n'],
    ).toBeGreaterThan(0)
  },
)

test.skipIf(!onSqlite)(
  'the derived database keeps no row of them',
  async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'the start-up reload drops a Pessoa and a Session the store no longer has',
  async () => {
    const fixture = useFixture()
    const { as, own } = await world(fixture)
    // A database built before the deletion (a `db:publish` of an older
    // filmes-dados) comes back on the next deploy.
    const before = join(fixture.root, 'before.sqlite')
    copyFileSync(fixture.database, before)
    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)
    copyFileSync(before, fixture.database)
    expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).not.toEqual([])

    await fixture.ok(reloadData)

    expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).toEqual([])
    expect(
      rows(fixture.database, 'SELECT * FROM sessoes WHERE id = ?', own),
    ).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'logging in again with her Google makes a new, empty Conta',
  async () => {
    const fixture = useFixture()
    const { ana, as } = await world(fixture)
    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    const again = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )

    expect(again.kind).toBe('account')
    if (again.kind !== 'account') return
    expect(again.created).toBe(true)
    expect(again.account).not.toBe(ana.account)
    const view = await fixture.ok(
      personView('ana'),
      {},
      { account: again.account },
    )
    expect(view.vetoes).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'a Pessoa another Conta also keeps stays, and so do Beto’s',
  async () => {
    const fixture = useFixture()
    const { as, beto } = await world(fixture)
    // Beto keeps Caio too.
    const users = new DatabaseSync(fixture.usersDb)
    users
      .prepare("INSERT INTO person_access VALUES ('caio', ?, 'keeper')")
      .run(beto.account)
    users.close()

    const result = await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    expect(result.people).toEqual(['ana'])
    expect(fixture.docs.exists('people/caio.md')).toBe(true)
    expect(fixture.docs.exists('people/beto.md')).toBe(true)
  },
)

test.skipIf(!onSqlite)(
  'in an open Session she leaves the Presentes, and the Session goes on',
  async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)
    const open = await fixture.ok(
      recommendSession({ attendees: ['beto', 'ana', 'caio'], count: 3 }),
      {},
      { owner: 'beto', account: null },
    )
    const id = open.session.id

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    const front = frontOf(fixture.docs.read(doc('sessions', `${id}.md`)))
    expect(front.attendees).toEqual(['beto'])
    expect(front.owner).toBe('beto')
    const redone = await fixture.ok(
      recommendSession({ session: id, attendees: ['beto'], count: 3 }),
      {},
      { owner: 'beto', account: null },
    )
    expect(redone.session.id).toBe(id)
  },
)

test.skipIf(!onSqlite)(
  'two of them in one told Session are two Pessoas excluídas',
  async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)
    const shared = await fixture.ok(
      recommendSession({ attendees: ['beto', 'ana', 'caio'], count: 3 }),
      {},
      { owner: 'beto', account: null },
    )
    const id = shared.session.id
    await fixture.ok(
      recordFeedback({
        session: id,
        film: shared.films[0]!.id,
        ratings: ['beto=4', 'caio=3'],
      }),
      {},
      { owner: 'beto', account: null },
    )

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    const front = frontOf(fixture.docs.read(doc('sessions', `${id}.md`)))
    expect(front.attendees).toEqual([
      'beto',
      'pessoa-excluida',
      'pessoa-excluida-2',
    ])
    expect(
      front.feedback.reactions.map((r: { person: string }) => r.person),
    ).toEqual(['beto'])
  },
)

test.skipIf(!onSqlite)(
  'her Histórico, Listas, Seguir, Bloqueios and Denúncias go, and others’ stop naming her',
  async () => {
    const fixture = useFixture()
    /** A Conta, logged in; an admin with `admin: true` in her file. */
    const user = async (sub: string, name: string, isAdmin = false) => {
      const { account, person } = await signUp(fixture, sub, name)
      if (isAdmin) {
        const path = `people/${person}.md`
        fixture.docs.write(
          path,
          fixture.docs.read(path).replace(/^---\n/u, '---\nadmin: true\n'),
        )
      }
      return { account, owner: person } satisfies RunOptions
    }
    const ana = await user('ana', 'Ana', true)
    const beto = await user('beto', 'Beto')
    const carla = await user('carla', 'Carla')
    const dani = await user('dani', 'Dani', true)
    await fixture.ok(
      watch(ana.owner, {
        film: 'tt9000101',
        watched: null,
        text: 'Ana chorou',
      }),
      {},
      ana,
    )
    const list = await fixture.ok(
      listCreate({ title: 'Da Ana', items: [{ film: 'tt9000102' }] }),
      {},
      ana,
    )
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    await fixture.ok(follow({ handle: 'ana' }), {}, beto)
    // 000001, hers; Carla then blocks her.
    await fixture.ok(flag({ target: 'profile:carla', reason: 'spam' }), {}, ana)
    await fixture.ok(block({ handle: 'ana' }), {}, carla)
    // 000002, Carla's on Beto, which Ana dismisses as admin; she hides Beto.
    await fixture.ok(
      flag({ target: 'profile:beto', reason: 'spam' }),
      {},
      carla,
    )
    await fixture.ok(dismissFlag({ id: '000002' }), {}, ana)
    await fixture.ok(hide({ target: 'profile:beto', reason: 'teste' }), {}, ana)
    // 000003, Beto's on her, which Dani resolves by hiding her Perfil.
    await fixture.ok(
      flag({
        target: 'profile:ana',
        reason: 'harassment',
        text: 'Ana me ofendeu',
      }),
      {},
      beto,
    )
    await fixture.ok(
      profileHide({ handle: 'ana', reason: 'ofensas' }),
      {},
      dani,
    )

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana)

    for (const path of [
      'lists/ana',
      'follows/ana.md',
      'blocks/ana.md',
      'moderation/flags/000001.md',
      'moderation/flags/000003.md',
    ])
      expect({ path, exists: fixture.docs.exists(path) }).toEqual({
        path,
        exists: false,
      })
    expect(fixture.docs.read('follows/beto.md')).not.toMatch(/\bana\b/u)
    expect(fixture.docs.read('blocks/carla.md')).not.toMatch(/\bana\b/u)
    const kept = fixture.docs.read('moderation/flags/000002.md')
    expect(kept).toContain('resolved_by: pessoa-excluida')
    expect(kept).not.toMatch(/\bana\b/u)
    const hidden = fixture.docs.read('moderation/hidden.md')
    expect(hidden).not.toContain('profile:ana')
    expect(hidden).toContain('profile:beto')
    expect(hidden).toContain('by: pessoa-excluida')
    expect(
      (await fixture.ok(followers({ handle: 'beto', viewer: 'beto' }))).total,
    ).toBe(0)
    expect([
      ...rows(
        fixture.database,
        'SELECT * FROM watch_notes WHERE person = ?',
        'ana',
      ),
      ...rows(
        fixture.database,
        'SELECT * FROM follows WHERE follower = ? OR followed = ?',
        'ana',
        'ana',
      ),
      ...rows(
        fixture.database,
        'SELECT * FROM film_lists WHERE owner = ?',
        'ana',
      ),
      ...rows(
        fixture.database,
        'SELECT * FROM film_list_items WHERE list = ?',
        list.id,
      ),
    ]).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'her Curtidas and Comentários públicos go, and those others left on her items too',
  async () => {
    const fixture = useFixture()
    const user = async (sub: string, name: string, isAdmin = false) => {
      const { account, person } = await signUp(fixture, sub, name)
      if (isAdmin) {
        const path = `people/${person}.md`
        fixture.docs.write(
          path,
          fixture.docs.read(path).replace(/^---\n/u, '---\nadmin: true\n'),
        )
      }
      return { account, owner: person } satisfies RunOptions
    }
    const ana = await user('ana', 'Ana', true)
    const beto = await user('beto', 'Beto')
    const carla = await user('carla', 'Carla')
    // Her and his watches that were Diário entries keep `diary:` targets.
    legacyEntry(fixture.docs, ana.owner, '2026-11-20-1', {
      film: 'tt9000101',
      watched: '2026-11-20',
      writeup: 'O farol',
    })
    legacyEntry(fixture.docs, beto.owner, '2026-11-20-2', {
      film: 'tt9000102',
      watched: '2026-11-20',
      writeup: 'A ponte',
    })
    await fixture.ok(reloadData)
    const hers = { id: '2026-11-20-1' }
    const his = { id: '2026-11-20-2' }
    const list = await fixture.ok(
      listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
      {},
      ana,
    )
    const herEntry = `diary:${hers.id}`
    const herList = `list:${list.id}`
    const hisEntry = `diary:${his.id}`
    // Beto and Carla on her items; Ana and Carla on his.
    await fixture.ok(heart({ target: herEntry }), {}, beto)
    await fixture.ok(heart({ target: herList }), {}, carla)
    await fixture.ok(heart({ target: hisEntry }), {}, carla)
    await fixture.ok(heart({ target: hisEntry }), {}, ana)
    const onHers = await fixture.ok(
      comment({ target: herEntry, text: 'Lindo' }),
      {},
      beto,
    )
    await fixture.ok(comment({ target: herList, text: 'Boa lista' }), {}, carla)
    const herSaying = await fixture.ok(
      comment({ target: hisEntry, text: 'Ana aqui' }),
      {},
      ana,
    )
    const carlas = await fixture.ok(
      comment({ target: hisEntry, text: 'Spam' }),
      {},
      carla,
    )
    // 000001 on her comment, 000002 on Beto's comment on her entry;
    // 000003 on Carla's, which Ana hides as admin.
    for (const [target, as] of [
      [`comment:${herSaying.id}`, carla],
      [`comment:${onHers.id}`, carla],
      [`comment:${carlas.id}`, beto],
    ] as const)
      await fixture.ok(flag({ target, reason: 'spam' }), {}, as)
    await fixture.ok(
      hide({ target: `comment:${herSaying.id}`, reason: 'x' }),
      {},
      ana,
    )
    await fixture.ok(
      hide({ target: `comment:${carlas.id}`, reason: 'spam' }),
      {},
      ana,
    )

    const before = join(fixture.root, 'before.sqlite')
    copyFileSync(fixture.database, before)
    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana)
    const reactions = () => [
      ...rows(fixture.database, 'SELECT person, target FROM hearts'),
      ...rows(fixture.database, 'SELECT id FROM public_comments'),
    ]
    const after = reactions()
    // A database built before the deletion comes back on the next deploy.
    copyFileSync(before, fixture.database)
    await fixture.ok(reloadData)
    expect(reactions()).toEqual(after)

    expect(fixture.docs.exists('hearts/ana.md')).toBe(false)
    expect(fixture.docs.read('hearts/beto.md')).not.toContain(herEntry)
    const carlaHearts = fixture.docs.read('hearts/carla.md')
    expect(carlaHearts).not.toContain(herList)
    expect(carlaHearts).toContain(hisEntry)
    expect(fixture.docs.list('comments')).toEqual([
      `comments/diary/${his.id}/${carlas.id}.md`,
    ])
    for (const id of ['000001', '000002'])
      expect(fixture.docs.exists(`moderation/flags/${id}.md`)).toBe(false)
    const kept = fixture.docs.read('moderation/flags/000003.md')
    expect(kept).toContain('resolved_by: pessoa-excluida')
    const hidden = fixture.docs.read('moderation/hidden.md')
    expect(hidden).not.toContain(herSaying.id)
    expect(hidden).toContain(`comment:${carlas.id}`)
    expect(hidden).toContain('by: pessoa-excluida')
    expect(after).toEqual([
      { person: 'carla', target: hisEntry },
      { id: carlas.id },
    ])
  },
)

test.skipIf(!onSqlite)(
  'another Pessoa’s file that names her says "Pessoa excluída"',
  async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)
    const file = 'people/beto.md'
    fixture.docs.write(
      file,
      `${fixture.docs.read(file).trimEnd()}\n\n## Relatos\n\n- 2026-11-20 · descrição do Dono · genérico · "a Ana diz que ele ama terror"\n`,
    )

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    const text = fixture.docs.read(file)
    expect(text).toContain('"a Pessoa excluída diz que ele ama terror"')
    expect(text).not.toContain('Ana')
  },
)

test.skipIf(!onSqlite)(
  'a Dono of before sign-up leaves the Pessoas of before while another Dono is there',
  async () => {
    const fixture = useFixture()
    const bruno = await fixture.ok(
      signIn({ sub: 'bruno', email: 'bruno@example.org', name: 'Bruno' }),
    )
    if (bruno.kind !== 'account') throw new Error('no account')
    const as: RunOptions = { account: bruno.account }

    expect((await fixture.ok(accountDeletion, {}, as)).people).toEqual([])
    const result = await fixture.ok(
      deleteMyAccount({ confirm: 'bruno' }),
      {},
      as,
    )

    expect(result.people).toEqual(['bruno'])
    expect(fixture.docs.exists('people/bruno.md')).toBe(false)
    for (const slug of ['iara', 'teo', 'vera'])
      expect(fixture.docs.exists(`people/${slug}.md`)).toBe(true)
  },
)

test.skipIf(!onSqlite)(
  'her stored Notas previstas and those of the Pessoas she keeps go, Beto’s stay',
  async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)
    for (const person of ['ana', 'caio', 'beto'])
      await fixture.ok(computePredictions({ person }), {}, { account: null })
    const cache = fixture.database.replace(/\.sqlite$/, '-cache.sqlite')
    const people = () =>
      rows(
        cache,
        'SELECT person FROM predicted_sets UNION SELECT person FROM predicted_films ORDER BY person',
      ).map((r) => String(r['person']))
    expect(people()).toEqual(['ana', 'beto', 'caio'])

    await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

    expect(people()).toEqual(['beto'])
  },
)

test.skipIf(!onSqlite)('the wrong handle deletes nothing', async () => {
  const fixture = useFixture()
  const { as } = await world(fixture)

  const outcome = await fixture.run(
    deleteMyAccount({ confirm: 'Ana ' }),
    {},
    as,
  )

  expect(outcome.output).toMatchObject({
    error: { code: 'invalid_usage', reason: 'wrong_handle' },
  })
  expect(fixture.docs.exists('people/ana.md')).toBe(true)
})

test.skipIf(!onSqlite)('a run without a Conta deletes nothing', async () => {
  const fixture = useFixture()
  await world(fixture)

  expect(await codeOf(fixture.run(deleteMyAccount({ confirm: 'ana' })))).toBe(
    'invalid_usage',
  )
})
