import { command } from '../../test/domain-command'
import { reactionsInput } from '#/content/social-inputs'
// `/u/<handle>/viu/<film>` (#1682, map #1676): a film of her "Já viu" opens
// for whoever sees it on her Perfil, with its Curtidas and comments, and
// is the 404 everywhere else.
import {
  diaryAdd,
  makeEngine,
  personRate,
  setShowWatched,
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
import { reactionAction, reactionsOf } from './reactions'
import { watchedPage } from './watched-page'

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

/** Ana rated one film on Dar notas and wrote a Diário entry on another;
 * Beto is there to look and react. */
const scene = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    personRate({ person: 'ana', ratings: [{ film: 'tt9000101', rating: 9 }] }),
    {},
    ana.as,
  )
  await fixture.ok(diaryAdd({ film: 'tt9000401', rating: 8 }), {}, ana.as)
  return { ana, beto }
}

const page = (
  fixture: Fixture,
  handle: string,
  film: string,
  viewer: string | null,
) => withEngine(fixture, (engine) => watchedPage(engine, handle, film, viewer))

describe('the page of a film she watched', () => {
  it('shows her Nota and the film to anyone who sees her Perfil', async () => {
    const fixture = useFixture()
    await scene(fixture)

    for (const viewer of ['beto', null]) {
      const read = await page(fixture, 'ana', 'tt9000101', viewer)
      if (read === null || read === 'unknown') throw new Error(String(read))
      expect(read.mark).toMatchObject({
        handle: 'ana',
        name: 'Ana',
        film: 'tt9000101',
        rating: 9,
        nights: [],
        target: 'seen:ana.tt9000101',
      })
    }
  })

  it('is the 404 for a film not in her Já viu, an unknown Pessoa and the switch off', async () => {
    const fixture = useFixture()
    const { ana } = await scene(fixture)

    for (const [handle, film] of [
      ['ana', 'tt9000401'],
      ['ana', 'tt9000201'],
      ['ninguem', 'tt9000101'],
    ] as const)
      expect(await page(fixture, handle, film, 'beto')).toBe('unknown')
    await fixture.ok(
      setShowWatched({
        person: 'ana',
        show: false,
        author: { name: 'Ana', email: 'ana@example.org' },
      }),
      {},
      ana.as,
    )
    expect(await page(fixture, 'ana', 'tt9000101', 'beto')).toBe('unknown')
  })
})

describe('watched film reactions', () => {
  it('takes a Curtida and a comment from its own form', async () => {
    const fixture = useFixture()
    const { beto } = await scene(fixture)
    const back = '/u/ana/viu/tt9000101'
    const target = 'seen:ana.tt9000101'

    for (const fields of [
      { acao: 'curtir', alvo: target, voltar: back },
      { acao: 'comentar', alvo: target, texto: 'Que farol!', voltar: back },
    ]) {
      const body = new URLSearchParams()
      for (const [name, value] of Object.entries(fields)) body.set(name, value)
      const response = await withEngine(fixture, (engine) =>
        reactionAction(
          command(reactionsInput, {
            headers: { origin: ORIGIN },
            fields: body,
          }),
          beto.owner,
          engine,
          ORIGIN,
        ),
      )
      expect(response.to).toMatch(
        /^\/u\/ana\/viu\/tt9000101(?:\?reacao=comentado)?#/u,
      )
    }
    const read = await withEngine(fixture, (engine) =>
      reactionsOf(engine, target, null),
    )
    expect(read).toMatchObject({ owner: 'ana', hearts: 1, total: 1 })
  })
})
