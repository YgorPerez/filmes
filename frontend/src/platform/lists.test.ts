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
import { Route as Clone } from '#/routes/lista/clonar'
import { Route as Create } from '#/routes/lista/criar'
import { Route as Remove } from '#/routes/lista/excluir'
import { Route as Save } from '#/routes/lista/salvar'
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

const post = (
  path: string,
  fields: readonly (readonly [string, string])[],
  origin = ORIGIN,
) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin },
    body,
  })
}

const location = (response: Response) => response.headers.get('Location')

/** The editor's whole form for `list`, with `extra` fields. */
const editorForm = (
  id: string,
  films: readonly (readonly [string, string])[],
  extra: readonly (readonly [string, string])[] = [],
) => [
  ['id', id] as const,
  ['titulo', 'Faróis'] as const,
  ['descricao', 'Os do mar.'] as const,
  ...films.flatMap(([film, note]) => [
    ['filme', film] as const,
    ['nota', note] as const,
  ]),
  ...extra,
]

describe('a new Lista', () => {
  it('is created private and opens in her editor', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await withEngine(fixture, async (engine) => {
      const response = await createAction(
        post('/lista/criar', [['titulo', '  Faróis  ']]),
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
        post('/lista/criar', [['titulo', ' ']]),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(blank)).toBe('/listas?erro=titulo')
      const long = await createAction(
        post('/lista/criar', [['titulo', 'x'.repeat(101)]]),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(long)).toBe('/listas?erro=longo')
      const foreign = await createAction(
        post('/lista/criar', [['titulo', 'Faróis']], 'https://outro.example'),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(foreign.status).toBe(403)
      expect(await myLists(engine, ana.owner)).toEqual([])
    })
  })
})

describe('the editor', () => {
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
        post(
          '/lista/salvar',
          editorForm(
            list.id,
            [
              ['tt9000102', ''],
              ['tt9000101', '  O farol.  '],
            ],
            [
              ['numerada', 'sim'],
              ['visibilidade', 'publica'],
            ],
          ),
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

  it('moves and takes out a film by its button before the JavaScript', async () => {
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
    const films = [
      ['tt9000101', ''],
      ['tt9000102', ''],
      ['tt9000103', ''],
    ] as const
    await withEngine(fixture, async (engine) => {
      const up = await saveAction(
        post(
          '/lista/salvar',
          editorForm(list.id, films, [['mover', '2:cima']]),
        ),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(up)).toBe(`/listas/${list.id}?feito=salva#filmes`)
      const afterMove = await listEditor(engine, ana.owner, list.id)
      expect(
        afterMove !== null &&
          afterMove !== 'unknown' &&
          afterMove.items.map((i) => i.film),
      ).toEqual(['tt9000101', 'tt9000103', 'tt9000102'])
      await saveAction(
        post('/lista/salvar', editorForm(list.id, films, [['tirar', '0']])),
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
        post(
          '/lista/salvar',
          editorForm(
            list.id,
            [],
            [
              ['buscar', 'farol'],
              ['buscar-catalogo', 'sim'],
            ],
          ),
        ),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(response)).toBe(
        `/listas/${list.id}?buscar=farol#adicionar`,
      )
    })
  })

  it('refuses a film not in the Catálogo and a blank title, keeping the Lista', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    await withEngine(fixture, async (engine) => {
      const unknown = await saveAction(
        post('/lista/salvar', editorForm(list.id, [['tt0000000', '']])),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(unknown)).toBe(`/listas/${list.id}?erro=filme`)
      const blank = await saveAction(
        post('/lista/salvar', [
          ['id', list.id],
          ['titulo', ''],
        ]),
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
        post('/lista/salvar', editorForm(list.id, [])),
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
        post('/lista/excluir', [['id', list.id]]),
        bia.owner,
        engine,
        ORIGIN,
      )
      expect(location(refused)).toBe(`/listas/${list.id}?erro=falha`)
      const removed = await removeAction(
        post('/lista/excluir', [['id', list.id]]),
        ana.owner,
        engine,
        ORIGIN,
      )
      expect(location(removed)).toBe('/listas?feito=excluida')
      expect(await myLists(engine, ana.owner)).toEqual([])
    })
  })
})

describe('the public Lista', () => {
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
        post('/lista/clonar', [['id', list.id]]),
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
        post('/lista/clonar', [['id', list.id]]),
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
        post('/lista/criar', [['titulo', 'Faróis']]),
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
})

describe('the Listas routes', () => {
  it('send a POST with no login to the login', async () => {
    for (const route of [Create, Save, Remove, Clone]) {
      const handlers = route.options.server?.handlers as {
        POST: (ctx: { request: Request }) => Promise<Response>
      }
      const response = await handlers.POST({
        request: post('/lista/x', [['id', 'x']]),
      })
      expect(response.status).toBe(303)
      expect(location(response)).toBe('/entrar')
    }
  })
})
