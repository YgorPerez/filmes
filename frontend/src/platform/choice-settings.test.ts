// Como o app escolhe on the web (#1000): the screen reads her settings, the
// form saves what she picked (only what is off the default stays), "Voltar
// ao padrão" takes them all back, and a value the engine refuses or a post
// from elsewhere changes nothing; a Dono sets them for another Pessoa, and
// an elo's preview writes nothing (#1300). The real engine over the
// fixture.
import { choiceSettings, makeEngine, type Engine } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Route as Post } from '#/routes/meu-gosto/como-escolhe/enviar'
import {
  choiceSettingsAction,
  choiceSettingsPage,
  linkWeightPreview,
} from './choice-settings'

const ORIGIN = 'http://localhost'
const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const post = (fields: Record<string, string>, origin = ORIGIN) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/meu-gosto/como-escolhe/enviar`, {
    method: 'POST',
    headers: { origin },
    body,
  })
}

async function withEngine<A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
): Promise<A> {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const send = (
  fixture: Fixture,
  fields: Record<string, string>,
  origin?: string,
) =>
  withEngine(fixture, (engine) =>
    choiceSettingsAction(post(fields, origin), BRUNO, engine, ORIGIN),
  )

const savedOf = async (fixture: Fixture) =>
  (await fixture.ok(choiceSettings({ person: 'bruno' }))).settings

it('reads her values with the defaults', async () => {
  const fixture = useFixture()

  const page = await withEngine(fixture, (engine) =>
    choiceSettingsPage(engine, BRUNO),
  )

  expect(page?.person).toBe('bruno')
  expect(page?.values).toEqual(page?.defaults)
  expect(page?.values.film).toEqual({ min_rating: 7, min_votes: 1000 })
})

it('saves the form, keeping only what is off the default', async () => {
  const fixture = useFixture()

  const answer = await send(fixture, {
    'film-min_rating': '7.5',
    'film-min_votes': '1000',
    'show-min_rating': '7',
    'show-min_votes': '5000',
    'link-director': '2',
    'link-genre': '0.3',
    'bonus-critics': '0',
    'bonus-era': 'nada',
  })

  expect(answer.status).toBe(303)
  expect(answer.headers.get('location')).toBe(
    '/meu-gosto/como-escolhe?feito=salvo',
  )
  expect(await savedOf(fixture)).toEqual({
    film: { min_rating: 7.5 },
    show: { min_votes: 5000 },
    links: { director: 2 },
    bonuses: { critics: 0 },
  })
})

it('"Voltar ao padrão" takes every value back', async () => {
  const fixture = useFixture()
  await send(fixture, { 'link-cast': '1' })

  const answer = await send(fixture, { acao: 'padrao', 'link-cast': '1' })

  expect(answer.headers.get('location')).toBe(
    '/meu-gosto/como-escolhe?feito=padrao',
  )
  expect(await savedOf(fixture)).toEqual({})
})

it('a value the engine refuses comes back as invalido, and nothing changes', async () => {
  const fixture = useFixture()
  await send(fixture, { 'link-cast': '1' })

  const answer = await send(fixture, { 'film-min_rating': '12' })

  expect(answer.headers.get('location')).toBe(
    '/meu-gosto/como-escolhe?erro=invalido',
  )
  expect(await savedOf(fixture)).toEqual({ links: { cast: 1 } })
})

it('a form from another site is refused; no Dono goes to the login', async () => {
  const fixture = useFixture()

  const other = await send(fixture, { 'link-cast': '1' }, 'https://elsewhere')
  const nobody = await withEngine(fixture, (engine) =>
    choiceSettingsAction(post({ 'link-cast': '1' }), null, engine, ORIGIN),
  )

  expect(other.status).toBe(403)
  expect(nobody.headers.get('location')).toBe('/entrar')
  expect(await savedOf(fixture)).toEqual({})
})

it('the route sends a POST with no login to the login', async () => {
  const handlers = Post.options.server?.handlers as {
    POST: (ctx: { request: Request }) => Promise<Response>
  }

  const response = await handlers.POST({ request: post({ 'link-cast': '1' }) })

  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('/entrar')
})

it('a Dono sets them for another Pessoa, and comes back to her screen', async () => {
  const fixture = useFixture()

  const answer = await send(fixture, { pessoa: 'iara', 'link-cast': '0' })

  expect(answer.headers.get('location')).toBe(
    '/meu-gosto/como-escolhe?pessoa=iara&feito=salvo',
  )
  expect(
    (await fixture.ok(choiceSettings({ person: 'iara' }))).settings,
  ).toEqual({ links: { cast: 0 } })
  expect(await savedOf(fixture)).toEqual({})
})

it("an elo's preview gives her top 10 now and with the weight, saving nothing", async () => {
  const fixture = useFixture()

  const preview = await withEngine(fixture, (engine) =>
    linkWeightPreview(engine, BRUNO, {
      person: 'bruno',
      link: 'director',
      weight: 0,
    }),
  )

  expect(preview).toMatchObject({ link: 'director', from: 1, weight: 0 })
  expect(preview?.now.length).toBeGreaterThan(0)
  expect(await savedOf(fixture)).toEqual({})
})
