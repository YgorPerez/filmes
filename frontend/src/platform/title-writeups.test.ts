// The Finder's Resenhas on the page of a title (#3832): the first few with the page and the rest on demand, on the
// site (a visitor's page too), on the phone and on the TV. Who may read one is the engine's
// (`packages/engine/test/social/title-writeups.test.ts`).

import { randomBytes } from 'node:crypto'
import {
  avatarSet,
  block,
  childBirthYearSet,
  personSeen,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import type { TitlePage, TitleWriteupsPage } from '@filmes/finder/title-page'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import { expect, test, vi } from 'vite-plus/test'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { linkKeys, pairedDevice, tvOrigin, tvOwner } from '../../test/finder'
import * as engines from './engine'
import { appTitleBundle } from './film-page'
import { appTitleWriteups } from './lists'
import { personalRequest } from './finder-personal'
import { requestLimit } from './owners'

/** Free for all ages, and for 12 (tests/fixture/LEIAME.md). */
const [FREE, TWELVE] = ['tt9000101', 'tt9000104'] as const

const account = async (engine: Engine, sub: string, name: string) => {
  const done = await engine.run(
    signedUp({ sub, name, email: `${sub}@example.org` }),
  )
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  return {
    owner: done.output.login.person,
    account: done.output.account,
  } satisfies RunOptions
}

const write = async (
  engine: Engine,
  as: { owner: string },
  film: string,
  fields: { text: string; private?: boolean },
) => {
  const done = await engine.run(
    personSeen({ person: as.owner, film, watched: '2026-11-18', ...fields }),
    as,
  )
  expect(done.exitCode).toBe(0)
}

/** The Casa's device, and what four others wrote of the two films. */
async function written(fixture: Fixture) {
  linkKeys(fixture)
  const tv = await pairedDevice(fixture)
  const { engine, api, deviceToken } = tv
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const people = []
  for (const name of ['Alda', 'Caio', 'Dora', 'Elis']) {
    const as = await account(engine, name.toLowerCase(), name)
    people.push(as)
    await write(engine, as, FREE, { text: `De ${name}.` })
  }
  await write(engine, people[0]!, TWELVE, { text: 'As horas de Alda.' })
  const deps = {
    verify: async () => null as never,
    siteLink: () => '',
    engine,
    reads: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
    writes: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
    cursorKey: randomBytes(32),
    editLock: fixture.root + '/edits.lock',
  }
  const phone = (path: string, person: string) =>
    personalRequest(
      new Request(`${tvOrigin}/api/pessoal/${path}`, {
        headers: {
          authorization: `Bearer ${deviceToken}`,
          [PAGE_PROFILE]: person,
        },
      }),
      path.split('?')[0]!,
      deps,
    )
  const onTv = (query: object, person: string, path = 'resenhas') =>
    api('amigos', deviceToken, { person, op: 'ler', path, query })
  return { ...tv, people, phone, onTv }
}

const page = async (response: Response) => {
  expect(response.status).toBe(200)
  return (await response.json()) as TitleWriteupsPage
}
const authors = (view: Pick<TitleWriteupsPage, 'items'>) =>
  view.items.map((item) => item.person.name).toSorted()

/** Iara is 10: nothing over L. */
const childOf = async (engine: Engine) => {
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const set = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    { owner: 'bruno', account: done.output.account },
  )
  expect(set.exitCode).toBe(0)
}

test('a visitor’s page has the first three, without the "só eu" ones, and reads the rest on demand', async () => {
  const { engine, people } = await written(useFixture())
  const hidden = await account(engine, 'gil', 'Gil')
  await write(engine, hidden, FREE, { text: 'Só minha.', private: true })

  const { view } = await appTitleBundle(FREE, null, false)
  expect(view?.writeups).toMatchObject({ total: 4, canReact: false })
  expect(view?.writeups?.items).toHaveLength(3)
  const all = await appTitleWriteups(FREE, null)
  expect(authors(all!)).toEqual(['Alda', 'Caio', 'Dora', 'Elis'])
  expect(all?.next).toBeNull()
  expect(all?.items[0]).toEqual({
    id: expect.any(String),
    target: expect.stringMatching(/^seen:/),
    person: { handle: expect.any(String), name: expect.any(String) },
    watched: '2026-11-18',
    rating: null,
    rewatched: false,
    text: expect.stringMatching(/^De /),
    spoiler: false,
    // A visitor gives no Curtida.
    counts: { hearts: 0, comments: 0 },
  })
  expect(people).toHaveLength(4)
  // Nobody wrote of this one: no section.
  expect(
    (await appTitleBundle('tt9000102', null, false)).view,
  ).not.toHaveProperty('writeups')
})

test('who is blocked reads none of the other’s, on the page nor on demand', async () => {
  const { engine, people } = await written(useFixture())
  const [alda, caio] = people
  const done = await engine.run(block({ handle: caio!.owner }), alda!)
  expect(done.exitCode).toBe(0)
  expect(authors((await appTitleWriteups(FREE, caio!.owner))!)).toEqual([
    'Caio',
    'Dora',
    'Elis',
  ])
  const mine = await appTitleWriteups(FREE, alda!.owner)
  expect(authors(mine!)).toEqual(['Alda', 'Dora', 'Elis'])
  // Her own takes no Curtida of hers; the others' do.
  expect(mine?.canReact).toBe(true)
  for (const { person, counts } of mine!.items)
    expect(['hearted' in counts, person.name]).toEqual([
      person.name !== 'Alda',
      person.name,
    ])
})

test('her Avatar comes on her own Resenha, to her alone', async () => {
  const { engine, people } = await written(useFixture())
  const [alda, caio] = people
  const set = await engine.run(
    avatarSet({ person: alda!.owner, avatar: 'fox' }),
    alda!,
  )
  expect(set.exitCode).toBe(0)
  const avatars = async (viewer: string | null) =>
    (await appTitleWriteups(FREE, viewer))!.items.flatMap(({ person }) =>
      person.avatar ? [[person.name, person.avatar]] : [],
    )
  expect(await avatars(alda!.owner)).toEqual([['Alda', 'fox']])
  expect(await avatars(caio!.owner)).toEqual([])
  expect(await avatars(null)).toEqual([])
})

test("a child's profile reads those of what her age allows, on the phone and the TV, and no other", async () => {
  const { engine, api, deviceToken, phone, onTv } = await written(useFixture())
  await childOf(engine)
  const title = async (film: string) =>
    api('titulo', deviceToken, { person: 'iara', film })
  const shown = (await (await title(FREE)).json()) as TitlePage
  expect(shown.writeups).toMatchObject({ total: 4, canReact: false })
  for (const read of [
    await phone(`resenhas?id=${FREE}`, 'iara'),
    await onTv({ id: FREE }, 'iara'),
  ]) {
    const all = await page(read)
    expect(authors(all)).toEqual(['Alda', 'Caio', 'Dora', 'Elis'])
    expect(all.canReact).toBe(false)
  }

  expect((await title(TWELVE)).status).toBe(404)
  for (const read of [
    await phone(`resenhas?id=${TWELVE}`, 'iara'),
    await onTv({ id: TWELVE }, 'iara'),
  ]) {
    expect(read.status).toBe(403)
    expect(await read.json()).toEqual({ error: 'child_limit' })
  }
  // Without a Conta, the rest of Amigos stays closed on the TV.
  expect((await onTv({}, 'iara')).status).toBe(403)
  expect((await onTv({ id: FREE }, 'iara', 'feed')).status).toBe(403)
})

test('the phone and the TV page through them with a cursor of that title alone', async () => {
  const { engine, phone, onTv } = await written(useFixture())
  for (let i = 0; i < 18; i += 1) {
    const as = await account(engine, `p${i}`, `Pessoa ${i}`)
    await write(engine, as, FREE, { text: `De ${i}.` })
  }
  for (const read of [
    (query: Record<string, string>) =>
      phone(`resenhas?${new URLSearchParams(query)}`, 'iara'),
    (query: Record<string, string>) => onTv(query, 'iara'),
  ]) {
    const first = await page(await read({ id: FREE }))
    expect([first.total, first.items.length]).toEqual([22, 20])
    const rest = await page(await read({ id: FREE, antes: first.next! }))
    expect([rest.items.length, rest.next]).toEqual([2, null])
    expect(
      new Set([...first.items, ...rest.items].map(({ target }) => target)).size,
    ).toBe(22)
    const other = await read({ id: TWELVE, antes: first.next! })
    expect(other.status).toBe(400)
    expect((await read({ id: 'nada' })).status).toBe(400)
  }
})
