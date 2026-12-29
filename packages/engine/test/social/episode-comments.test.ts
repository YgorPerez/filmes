import { addReleases, PARTS, RELEASE } from '../releases.ts'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipStored } from '../imports/zip.ts'
import { expect, test } from 'vite-plus/test'
import {
  rebuild,
  filmPage,
  exportMyData,
  deleteMyAccount,
  heart,
  commentRemove,
  commentEdit,
  reloadData,
  childBirthYearSet,
  socialCounts,
  setProfilePublic,
  block,
  flag,
  hide,
  comment,
  markEpisodes,
  publicComments,
} from '../../src/index.ts'
import { signUp, asAdmin } from '../data/accounts.ts'
import { ROOT, useFixture, onSqlite } from '../fixture.ts'

const target = 'episode:tt9050701.1.1'

test('an episode only shows the count until watched or explicitly opened', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana', 'Ana')
  const { person: viewer, as } = await signUp(f, 'beto', 'Beto')
  await f.ok(comment({ target, text: 'Que chegada!' }), {}, ana.as)
  const read = (reveal = false) =>
    f.ok(publicComments({ target, viewer, reveal }))
  expect(await read()).toMatchObject({ watched: false, total: 1, comments: [] })
  expect((await read(true)).comments).toMatchObject([
    { text: 'Que chegada!', watched: false },
  ])
  await f.ok(
    markEpisodes({
      person: viewer,
      show: 'tt9050701',
      episodes: ['tt9050711'],
    }),
    {},
    as,
  )
  expect(await read()).toMatchObject({
    watched: true,
    total: 1,
    comments: [{ text: 'Que chegada!', watched: true }],
  })
})

test('the episode count and reveal respect the reader, private profiles, blocks and moderation', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  const carla = await signUp(f, 'carla', 'Carla')
  const admin = await asAdmin(f)
  await f.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  const { id } = await f.ok(comment({ target, text: 'Final' }), {}, ana.as)
  const check = async (viewer: string | null, count: number) => {
    expect(
      await f.ok(socialCounts({ viewer, targets: [target] })),
    ).toMatchObject([{ comments: count }])
    const page = await f.ok(publicComments({ target, viewer, reveal: true }))
    expect(page.total).toBe(count)
    expect(page.comments).toHaveLength(count)
  }
  await check(null, 0)
  await check('teo', 0)
  await check('beto', 1)
  await f.ok(setProfilePublic({ person: 'ana', public: false }), {}, ana.as)
  await check('beto', 0)
  await check('ana', 1)
  await f.ok(setProfilePublic({ person: 'ana', public: true }), {}, ana.as)
  await f.ok(block({ handle: 'ana' }), {}, beto.as)
  await check('beto', 0)
  await check('carla', 1)
  const item = 'comment:' + id
  await f.ok(flag({ target: item, reason: 'spoiler' }), {}, carla.as)
  await f.ok(hide({ target: item, reason: 'spoiler' }), {}, admin)
  await check('carla', 0)
  await check('ana', 1)
  await f.ok(commentRemove({ id }), {}, ana.as)
  await f.ok(comment({ target, text: 'Outra coisa' }), {}, ana.as)
  await check('carla', 1)
})

test('the episode spoiler warning follows edits and reloads', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana', 'Ana')
  const { id } = await f.ok(
    comment({ target, text: 'A volta', spoiler: true }),
    {},
    ana.as,
  )
  await f.ok(reloadData)
  const read = async () =>
    (await f.ok(publicComments({ viewer: 'ana', target, reveal: true })))
      .comments
  expect(await read()).toMatchObject([{ spoiler: true }])
  await f.ok(
    commentEdit({ id, text: 'Sem contar o final', spoiler: false }),
    {},
    ana.as,
  )
  expect(await read()).toMatchObject([
    { spoiler: false, text: 'Sem contar o final' },
  ])
})

test('only visible hearts count, and deleting a comment removes its hearts', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  const post = () => f.ok(comment({ target, text: 'Bom!' }), {}, ana.as)
  const { id } = await post()
  const like = () => f.run(heart({ target: 'comment:' + id }), {}, beto.as)
  expect((await like()).exitCode).toBe(0)
  const read = async (viewer: string) =>
    (await f.ok(publicComments({ target, viewer, reveal: true }))).comments
  expect(await read('beto')).toMatchObject([{ hearted: true, hearts: 1 }])
  await f.ok(setProfilePublic({ person: 'beto', public: false }), {}, beto.as)
  expect(await read('ana')).toMatchObject([{ hearted: false, hearts: 0 }])
  await f.ok(commentRemove({ id }), {}, ana.as)
  await post()
  expect(await read('beto')).toMatchObject([{ hearted: false, hearts: 0 }])
  await f.ok(block({ handle: 'ana' }), {}, beto.as)
  expect((await like()).exitCode).not.toBe(0)
})

test.skipIf(!onSqlite)(
  'export includes episode comments and account removal clears the hearts on them',
  async () => {
    const f = useFixture()
    const ana = await signUp(f, 'ana', 'Ana')
    const beto = await signUp(f, 'beto', 'Beto')
    const { id } = await f.ok(
      comment({ target, text: 'Final', spoiler: true }),
      {},
      ana.as,
    )
    const item = 'comment:' + id
    await f.ok(heart({ target: item }), {}, beto.as)
    const files = async (account: string) =>
      unzipStored((await f.ok(exportMyData({ account }))).content)
    const note = (await files(ana.account)).get(
      'comments/episode/tt9050701.1.1/' + id + '.md',
    )
    expect(new TextDecoder().decode(note)).toContain('Final')
    await f.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana.as)
    expect(
      (await f.ok(publicComments({ viewer: 'beto', target, reveal: true })))
        .total,
    ).toBe(0)
    const hearts = (await files(beto.account)).get('hearts/beto.md')
    expect(new TextDecoder().decode(hearts)).not.toContain(item)
  },
)

test('the conversation stays at its place through a provisional id change, with a separate thread for an unnumbered episode', async () => {
  const f = useFixture()
  const catalog = join(f.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const episodes = join(catalog, 'episodios.csv')
  writeFileSync(
    episodes,
    readFileSync(episodes, 'utf8').replace('tt9050711,', 'tt0000123456,') +
      'tt9991234,tt9050701,,,Segredo,2019,44\n',
  )
  await f.ok(rebuild, { FILMES_CATALOGO: catalog })
  const ana = await signUp(f, 'ana', 'Ana')
  const { id } = await f.ok(comment({ target, text: 'A chegada' }), {}, ana.as)
  await f.ok(
    comment({ target: 'episode:tt9991234', text: 'Segredo' }),
    {},
    ana.as,
  )
  await f.ok(rebuild)
  const page = await f.ok(
    publicComments({ viewer: 'ana', target, reveal: true }),
  )
  expect(page.comments).toMatchObject([{ id, text: 'A chegada' }])
})

test('watching the other release opens only episodes with a certain match', async () => {
  const f = addReleases(useFixture())
  const viewer = 'vera'
  await f.ok(
    markEpisodes({
      person: viewer,
      show: RELEASE,
      episodes: PARTS.slice(0, 3),
    }),
  )
  expect((await f.ok(publicComments({ viewer, target }))).watched).toBe(true)
  expect(
    (await f.ok(publicComments({ viewer, target: 'episode:tt9050701.2.1' })))
      .watched,
  ).toBe(false)
})

test('two episodes at the same place have independent comments and watched state', async () => {
  const f = useFixture()
  const catalog = join(f.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const episodes = join(catalog, 'episodios.csv')
  writeFileSync(
    episodes,
    readFileSync(episodes, 'utf8') + 'tt9991234,tt9050701,1,1,Outro,2019,44\n',
  )
  await f.ok(rebuild, { FILMES_CATALOGO: catalog })
  const { person: viewer, as } = await signUp(f, 'ana', 'Ana')
  const page = await f.ok(filmPage({ id: 'tt9050701', viewer }))
  expect(
    page.seasons[0].episodes
      .filter((e) => e.ambiguous)
      .map((e) => e.episode)
      .sort(),
  ).toEqual(['tt9050711', 'tt9991234'])
  expect(
    (await f.run(comment({ target, text: 'Qual?' }), {}, as)).exitCode,
  ).not.toBe(0)
  await f.ok(comment({ target: 'episode:tt9050711', text: 'Chegada' }), {}, as)
  await f.ok(
    markEpisodes({
      person: viewer,
      show: 'tt9050701',
      episodes: ['tt9050711'],
    }),
    {},
    as,
  )
  expect(
    await f.ok(publicComments({ viewer, target: 'episode:tt9050711' })),
  ).toMatchObject({ watched: true, total: 1 })
  expect(
    await f.ok(publicComments({ viewer, target: 'episode:tt9991234' })),
  ).toMatchObject({ watched: false, total: 0 })
})
