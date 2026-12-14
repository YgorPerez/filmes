import type { ListEdit } from '#/content/list-mutations'
import {
  listCreate,
  listGet,
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import type { Owner } from './owners'
import {
  cloneAction,
  createAction,
  listEditor,
  myLists,
  publicList,
  removeAction,
  saveAction,
} from './lists'
import { profilePage } from './profile'

const ORIGIN = 'http://localhost'

/** A new Conta and her own Pessoa, as her first login makes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  const owner: Owner = {
    person: result.login.person,
    name,
    email: `${sub}@example.org`,
    admin: false,
  }
  return { as, owner }
}

const withEngine = async <A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
): Promise<A> => {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const command = <T>(data: T, origin = ORIGIN) => {
  const http = new Request('http://localhost/_serverFn/test', {
    method: 'POST',
    headers: { origin },
  })
  return { http, headers: http.headers, data }
}

const location = (response: import('./form-post').Result) => response.to

const draft = (id: string, changes: Partial<ListEdit> = {}): ListEdit => ({
  id,
  title: 'Faróis',
  description: 'Os do mar.',
  ranked: false,
  visibility: 'private',
  items: [],
  query: '',
  ...changes,
})

describe('a new Lista', () => {
  it('is created private and opens in her editor', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await withEngine(fixture, async (engine) => {
      const response = await createAction(
        command({ title: '  Faróis  ' }),
        ana.owner,
        engine,
        ORIGIN,
      )
      const to = location(response) ?? ''
      expect(to).toMatch(/^\/listas\/[^?]+\?feito=criada$/)
      const lists = await myLists(engine, ana.owner)
      expect(lists?.map((l) => [l.title, l.visibility])).toEqual([
        ['Faróis', 'private'],
      ])
      expect(to).toContain(lists?.[0]?.id)
    })
  })

  it('says what was wrong with the title, and refuses a foreign form', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await withEngine(fixture, async (engine) => {
      const blank = await createAction(
        command({ title: ' ' }),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(blank)).toBe('/listas?erro=titulo')
      const long = await createAction(
        command({ title: 'x'.repeat(101) }),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(long)).toBe('/listas?erro=longo')
      const foreign = await createAction(
        command({ title: 'Faróis' }, 'https://outro.example'),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(foreign.status).toBe(403)
      expect(await myLists(engine, ana.owner)).toEqual([])
    })
  })
})

// the editor:
it('saves the title, the order, the notes, ranked and public', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(
    listCreate({ title: 'Rascunho', visibility: 'private' }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    const response = await saveAction(
      command(
        draft(list.id, {
          items: [
            { film: 'tt9000102', note: '' },
            { film: 'tt9000101', note: '  O farol.  ' },
          ],
          ranked: true,
          visibility: 'public',
        }),
      ),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(response)).toBe(`/listas/${list.id}?feito=salva`)
    const saved = await listEditor(engine, ana.owner, list.id)
    if (saved === null || saved === 'unknown') throw new Error('no list')
    expect(saved).toMatchObject({
      title: 'Faróis',
      description: 'Os do mar.',
      ranked: true,
      visibility: 'public',
    })
    expect(saved.items.map((i) => [i.film, i.note])).toEqual([
      ['tt9000102', null],
      ['tt9000101', 'O farol.'],
    ])
  })
})

it('persists a reordered list and removed films', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(
    listCreate({
      title: 'Faróis',
      items: [{ film: 'tt9000101' }, { film: 'tt9000102' }],
    }),
    {},
    ana.as,
  )
  const films = ['tt9000101', 'tt9000102', 'tt9000103'].map((film) => ({
    film,
    note: '',
  }))
  await withEngine(fixture, async (engine) => {
    const up = await saveAction(
      command(draft(list.id, { items: [films[0]!, films[2]!, films[1]!] })),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(up)).toBe(`/listas/${list.id}?feito=salva`)
    const afterMove = await listEditor(engine, ana.owner, list.id)
    expect(
      afterMove !== null &&
        afterMove !== 'unknown' &&
        afterMove.items.map((i) => i.film),
    ).toEqual(['tt9000101', 'tt9000103', 'tt9000102'])
    await saveAction(
      command(draft(list.id, { items: films.slice(1) })),
      ana.owner,
      engine,
      ORIGIN,
    )
    const afterRemove = await listEditor(engine, ana.owner, list.id)
    expect(
      afterRemove !== null &&
        afterRemove !== 'unknown' &&
        afterRemove.items.map((i) => i.film),
    ).toEqual(['tt9000102', 'tt9000103'])
  })
})

it('saves and comes back with the search the form asked for', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  await withEngine(fixture, async (engine) => {
    const response = await saveAction(
      command(draft(list.id, { query: 'farol' })),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(response)).toBe(`/listas/${list.id}?buscar=farol#adicionar`)
  })
})

it('refuses a film not in the Catálogo and a blank title, keeping the Lista', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  await withEngine(fixture, async (engine) => {
    const unknown = await saveAction(
      command(draft(list.id, { items: [{ film: 'tt0000000', note: '' }] })),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(unknown)).toBe(`/listas/${list.id}?erro=filme`)
    const blank = await saveAction(
      command(draft(list.id, { title: '' })),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(blank)).toBe(`/listas/${list.id}?erro=titulo`)
    const kept = await listEditor(engine, ana.owner, list.id)
    expect(kept !== null && kept !== 'unknown' && kept.title).toBe('Faróis')
  })
})

it("is unknown for someone else's Lista, and so is her save", async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const bia = await signUp(fixture, 'bia', 'Bia')
  const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  await withEngine(fixture, async (engine) => {
    expect(await listEditor(engine, bia.owner, list.id)).toBe('unknown')
    expect(await listEditor(engine, bia.owner, 'nenhuma')).toBe('unknown')
    const response = await saveAction(
      command(draft(list.id)),
      bia.owner,
      engine,
      ORIGIN,
    )
    expect(location(response)).toBe(`/listas/${list.id}?erro=falha`)
    const kept = await listEditor(engine, ana.owner, list.id)
    expect(kept !== null && kept !== 'unknown' && kept.description).toBe(null)
  })
})

it('deletes her Lista, and only hers', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const bia = await signUp(fixture, 'bia', 'Bia')
  const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  await withEngine(fixture, async (engine) => {
    const refused = await removeAction(
      command({ id: list.id }),
      bia.owner,
      engine,
      ORIGIN,
    )
    expect(location(refused)).toBe(`/listas/${list.id}?erro=falha`)
    const removed = await removeAction(
      command({ id: list.id }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(location(removed)).toBe('/listas?feito=excluida')
    expect(await myLists(engine, ana.owner)).toEqual([])
  })
})

// the public Lista:
it('shows anyone her public Lista with her name, and copies it for another', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const bia = await signUp(fixture, 'bia', 'Bia')
  const list = await fixture.ok(
    listCreate({
      title: 'Faróis',
      ranked: true,
      items: [{ film: 'tt9000102' }, { film: 'tt9000101', note: 'O mar.' }],
    }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    const page = await publicList(engine, 'ana', list.id, null)
    if (page === null || page === 'unknown') throw new Error(String(page))
    expect(page.name).toBe('Ana')
    expect(page.viewer).toBe('visitor')
    expect(page.list.items.map((i) => i.film)).toEqual([
      'tt9000102',
      'tt9000101',
    ])
    expect(Object.keys(page.covers).toSorted()).toEqual([
      'tt9000101',
      'tt9000102',
    ])
    expect(JSON.stringify(page)).not.toContain('@')
    expect(await publicList(engine, 'ana', list.id, 'ana')).toMatchObject({
      viewer: 'owner',
    })
    expect(await publicList(engine, 'ana', list.id, 'bia')).toMatchObject({
      viewer: 'other',
    })
    // Under another handle, it is not there.
    expect(await publicList(engine, 'bia', list.id, null)).toBe('unknown')

    const response = await cloneAction(
      command({ id: list.id }),
      bia.owner,
      engine,
      ORIGIN,
    )
    expect(location(response)).toMatch(/^\/listas\/[^?]+\?feito=copiada$/)
    const [copy] = (await myLists(engine, bia.owner)) ?? []
    expect(copy).toMatchObject({
      title: 'Faróis',
      visibility: 'private',
      clonedFrom: list.id,
    })
    expect(location(response)).toContain(copy?.id)
  })
})

it('is unknown when private, to anyone but her', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(
    listCreate({ title: 'Só minha', visibility: 'private' }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    expect(await publicList(engine, 'ana', list.id, null)).toBe('unknown')
    expect(await publicList(engine, 'ana', 'nenhuma', null)).toBe('unknown')
    expect(await publicList(engine, 'ninguem', list.id, null)).toBe('unknown')
    expect(await publicList(engine, 'ana', list.id, 'ana')).toMatchObject({
      viewer: 'owner',
    })
    const refused = await cloneAction(
      command({ id: list.id }),
      { person: 'bruno', name: 'Bruno', email: 'b@x.org', admin: false },
      engine,
      ORIGIN,
    )
    expect(location(refused)).toBe('/listas?erro=falha')
  })
})

it('is on her Perfil, the public ones to others and all to her', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  await fixture.ok(
    listCreate({ title: 'Só minha', visibility: 'private' }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    const visitor = await profilePage(engine, 'ana', null, 1)
    if (visitor === null || visitor === 'unknown') throw new Error('none')
    expect(visitor.lists.map((l) => l.title)).toEqual(['Faróis'])
    expect(visitor.profile.counts.lists).toBe(1)
    const own = await profilePage(engine, 'ana', 'ana', 1)
    if (own === null || own === 'unknown') throw new Error('none')
    expect(own.lists.map((l) => l.title).toSorted()).toEqual([
      'Faróis',
      'Só minha',
    ])
  })
})

it('is null when the engine cannot answer', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
  const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
  try {
    expect(await publicList(engine, 'ana', list.id, null)).toBeNull()
    expect(await listEditor(engine, ana.owner, list.id)).toBeNull()
    expect(await myLists(engine, ana.owner)).toBeNull()
    const failed = await createAction(
      command({ title: 'Faróis' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    // The app's rule for an error with no reason of its own (`failureOf`).
    expect(location(failed)).toBe('/listas?erro=indisponivel')
  } finally {
    await engine.dispose()
  }
  // What the broken engine did not do.
  expect(
    (await fixture.ok(listGet({ id: list.id, viewer: 'ana' }))).title,
  ).toBe('Faróis')
})
