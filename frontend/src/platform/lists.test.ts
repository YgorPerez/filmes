import type { ListEdit } from '#/content/list-mutations'
import {
  listCreate,
  listGet,
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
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
  saveAction,
} from './lists'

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
