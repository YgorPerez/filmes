// "Em N Listas" and "Nos Favoritos de" (#1174) on the real engine fixture:
// what the film page reads, the page of every Lista, an id out of the
// Catálogo, and an engine that cannot run.
import {
  favoritesSet,
  follow,
  listCreate,
  makeEngine,
  signIn,
  type RunOptions,
} from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { FILM_PAGE_LISTS, filmListsFor, filmSocialFor } from './film-page'
import { profilePage } from './profile'

const FILM = 'tt9000101'

type Run = ReturnType<typeof makeEngine>['run']

/** A new Conta and her own Pessoa. */
const signUp = async (run: Run, sub: string, name: string) => {
  const outcome = await run(signIn({ sub, email: `${sub}@example.org`, name }))
  if (outcome.exitCode !== 0 || outcome.output.kind !== 'account')
    throw new Error('no account')
  const { account, login } = outcome.output
  return { person: login.person, as: { account, owner: login.person } }
}

const ok = async (run: Run, ...args: Parameters<Run>) => {
  const outcome = await run(...args)
  if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
}

/** Ana follows Beto, who has the film among his Favoritos and in
 * `FILM_PAGE_LISTS` + 1 public Listas. */
const seed = async (run: Run) => {
  const ana = await signUp(run, 'ana', 'Ana')
  const beto = await signUp(run, 'beto', 'Beto')
  const as: RunOptions = beto.as
  await ok(run, follow({ handle: 'beto' }), ana.as)
  await ok(run, favoritesSet({ person: 'beto', films: [FILM] }), as)
  for (let n = 0; n <= FILM_PAGE_LISTS; n++)
    await ok(run, listCreate({ title: `L${n}`, items: [{ film: FILM }] }), as)
}

it('reads the Listas, the Favoritos and the Perfil’s posters', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    await seed(engine.run)

    const social = await filmSocialFor(engine.run, FILM, 'ana')
    const all = await filmListsFor(engine.run, FILM, null, 1)
    const unknown = await filmListsFor(engine.run, 'tt0000000', null, 1)
    const profile = await profilePage(engine, 'beto', null, 1)

    expect(social?.lists).toMatchObject({
      total: FILM_PAGE_LISTS + 1,
      more: true,
    })
    expect(social?.lists.lists).toHaveLength(FILM_PAGE_LISTS)
    expect(social?.favorites).toMatchObject({
      total: 1,
      friends: [{ handle: 'beto', name: 'Beto' }],
    })
    expect(all).toMatchObject({ title: 'O Farol de Areia', more: false })
    expect(unknown).toBe('unknown')
    expect(profile).toMatchObject({
      favorites: [{ film: FILM, title: 'O Farol de Areia', poster: null }],
    })
  } finally {
    await engine.dispose()
  }
})

it('is null when the engine cannot run, and the error is logged', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_BANCO: `${fixture.root}/none.sqlite`,
  })
  try {
    expect(await filmSocialFor(engine.run, FILM, null)).toBeNull()
    expect(await filmListsFor(engine.run, FILM, null, 1)).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
    await engine.dispose()
  }
})
