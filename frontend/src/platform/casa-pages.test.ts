// A browser that entered with the Casa's password (#3679, spec #3671): every page of who watches there, by the one
// resolver of `profile-session.test.ts`, with nobody signed in. What closes a profile is in `casa-closing.test.ts`.

import { expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { listHouseholds, readVisiblePeople } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { changeCasaProfile } from '#/content/profile-change'
import { casaSite } from '../../test/casa-site'
import {
  AS_BRUNO,
  BORROWED,
  CASA,
  ORIGIN,
  PIN,
  whose,
} from '../../test/profile-site'

// Nothing is read from the host: only who may ask for it.
vi.mock('../../server/video-proxy', async (original) => ({
  ...(await original<typeof import('../../server/video-proxy')>()),
  streamVideo: async () => new Response('the film'),
}))

test('who watches has every page of hers there, and nobody is signed in', async () => {
  const { casa, owners, engine } = await casaSite(useFixture())
  // The Casa alone opens nobody.
  expect(await casa.inUse()).toBe('none')
  await casa.page('')
  expect(await casa.inUse()).toBe('none')

  await casa.page('bruno')
  expect(await casa.asks(owners.currentProfile)).toMatchObject({
    state: 'active',
    signed: null,
    borrowed: true,
    household: CASA,
  })
  // An admin's profile, with nothing of an admin nor his e-mail.
  expect(await casa.actor()).toMatchObject({
    person: 'bruno',
    email: '',
    admin: false,
    borrowed: true,
    casa: '/perfis?pessoa=bruno',
  })
  for (const strict of [owners.currentOwner, owners.currentRightsHolder])
    expect(await whose(casa.asks(strict))).toBe(BORROWED)

  // The engine takes the rest of the request as him alone.
  const run = (options: { owner?: string }) =>
    casa.asks(async (request) => {
      await owners.currentActor(request)
      return engine.run(listHouseholds({}), options)
    })
  expect(await run({ owner: 'bruno' })).toMatchObject({ exitCode: 0 })
  expect(await run({ owner: 'vera' })).toMatchObject({
    output: { error: { reason: 'borrowed_profile' } },
  })
  // One with no Conta sees herself, and not everything.
  await casa.page('teo')
  const seen = await casa.asks(async (request) => {
    const actor = await owners.currentActor(request)
    return engine.run(readVisiblePeople, { owner: actor!.person })
  })
  expect(seen.exitCode === 0 && seen.output.map((p) => p.slug)).toEqual(['teo'])
})

test('Amigos says who has no Conta to follow with', async () => {
  const { casa, owners } = await casaSite(useFixture())
  const { appProfileSearch, appFollowState } = await import('./lists')
  const people = (person: string, text = '') =>
    casa.asks(async (request) => {
      await owners.currentActor(request)
      return appProfileSearch(person, text)
    })
  // The Seguir of Vera's Perfil.
  const button = () =>
    casa.asks(async (request) =>
      appFollowState('vera', await owners.currentActor(request)),
    )
  await casa.page('iara')
  for (const text of ['', 'Vera'])
    expect(await people('iara', text)).toEqual({
      query: text,
      results: [],
      suggestions: [],
      follows: null,
      noConta: true,
    })
  expect(await button()).toBeNull()
  await casa.page('bruno')
  const his = await people('bruno')
  // Vera, as whoever enters a Casa and its members follow each other.
  expect(his).toMatchObject({ follows: 1 })
  expect(his).not.toHaveProperty('noConta')
  expect((await people('bruno', 'Vera')).results).toMatchObject([
    { handle: 'vera' },
  ])
  expect(await button()).toEqual({ following: true })
})

test('nothing of a login comes with it: no code for an app, no change of login, no action of her own', async () => {
  const { casa, owners, engine, scope } = await casaSite(useFixture())
  const { profileRefusal } = await import('./profile-session')
  await casa.page('bruno')
  const change = casa.request('/auth/perfil', { pessoa: 'bruno', casa: CASA })
  expect((await casa.send(change)).status).toBeGreaterThanOrEqual(400)
  const forgot = await casa.send(casa.request('/auth/pin', {}))
  expect(forgot.headers.get('location')).toBe('/entrar')
  for (const action of ['pin', 'salvar', 'senha', 'compartilhar', 'cancelar']) {
    const form = { pessoa: 'bruno', pin: PIN, casa: CASA }
    // As `server.ts` answers a refusal.
    const answer = await casa
      .post(action, form, 'bruno')
      .catch((error: unknown) => profileRefusal(error))
    expect({
      action,
      status: answer?.status,
      said: await answer?.json(),
    }).toEqual({ action, status: 403, said: { error: 'borrowed_profile' } })
  }

  // The engine refuses a route that would let it through, and the page is told
  // why. The operation is the app's own copy: `site` loads the app anew, and
  // the engine knows its errors by their class.
  const { setProfilePin } = await import('@filmes/engine')
  const past = await scope.withRequestScope(async () => {
    await owners.currentActor(casa.request('/'))
    const { output } = await engine.run(setProfilePin('bruno', PIN), AS_BRUNO)
    const page = scope.withProfileRefusal(new Response(null, { status: 500 }))
    return { output, page: page.status }
  })
  expect(past).toMatchObject({
    output: { error: { reason: 'borrowed_profile' } },
    page: 403,
  })

  // He has no PIN still: one set would have closed him, and shows on his face.
  expect(await casa.inUse()).toBe('bruno')
  const faces = await casa.asks(owners.openableFaces)
  const his = faces?.households[0]?.faces.find((f) => f.person === 'bruno')
  expect(his).toMatchObject({ person: 'bruno' })
  expect(his).not.toHaveProperty('pin')
})

test('in a group the pages are of who chooses, and the Casa goes back to the group', async () => {
  const { casa, casas, scope } = await casaSite(useFixture())
  const form = new URLSearchParams([
    ['pessoa', 'bruno'],
    ['pessoa', 'iara'],
    ['escolha', 'iara'],
  ])
  const asked = new Request(ORIGIN + '/api/casa/escolher', {
    method: 'POST',
    headers: casa.request('/').headers,
    body: form,
  })
  const chosen = await scope.withRequestScope(() =>
    casas.serveHouseholdLogin(asked, 'escolher'),
  )
  const home = chosen.headers.get('location')!
  const session = new URL(home, ORIGIN).searchParams.get('sessao')!
  expect(await casa.inUse()).toBe('none')
  expect((await casa.page('', session))?.selected?.viewers).toHaveLength(2)
  expect(await casa.actor()).toMatchObject({ person: 'iara', casa: home })
  // Every page's menu has them all.
  const { ownerView } = await import('#/content/owner')
  const shown = ownerView(await casa.actor())?.group
  expect(shown?.map(({ person }) => person)).toEqual(['bruno', 'iara'])
  expect(Object.keys(shown![0]!).toSorted()).toEqual([
    'avatar',
    'name',
    'person',
  ])
  // One of them alone again.
  await casa.page('bruno')
  expect(await casa.actor()).toMatchObject({
    person: 'bruno',
    casa: '/perfis?pessoa=bruno',
  })
  expect(await casa.actor()).not.toHaveProperty('group')
})

test('the Casa’s page shows whom it is asked for while another profile is open', async () => {
  const { casa, casas, owners } = await casaSite(useFixture())
  const { asCasaBrowser } = await import('./server-env')
  await casa.page('bruno')
  // The root of the page asks whose it is first.
  const seen = await casa.asks(async (request) => {
    await owners.currentActor(request)
    const view = await asCasaBrowser(() =>
      casas.goToProfiles(request, {
        person: 'iara',
        session: '',
        mode: 'saved',
      }),
    )
    // Out of it the request is still in the profile it began in.
    return { view, strict: await whose(owners.currentOwner(request)) }
  })
  expect(seen.view?.selected?.chooser).toBe('iara')
  expect(seen.strict).toBe(BORROWED)
  expect(await casa.inUse()).toBe('iara')
})

test('a login in the same browser wins over the Casa', async () => {
  const { casa, owners, casas } = await casaSite(useFixture())
  await casa.page('teo')
  await casa.signIn()
  expect(await casa.inUse()).toBe('vera')
  expect(await whose(casa.asks(owners.currentOwner))).toBe('vera')
  expect((await casa.asks(owners.openableFaces))?.own?.person).toBe('vera')
  expect(await casa.asks(async (r) => owners.fromCasaBrowser(r))).toBe(false)
  // As before, no profile of the Casa is changed with a login.
  const asked = casa.request('/api/casa/trocar', { pessoa: 'teo', pin: PIN })
  asked.headers.set('x-finder-profile', 'vera')
  expect((await casas.serveHouseholdLogin(asked, 'trocar')).status).toBe(403)
})

test('a page drawn for who was there before is refused', async () => {
  const { casa, owners, scope } = await casaSite(useFixture())
  await casa.page('teo')
  await casa.page('iara')
  const asks = (form: Record<string, string> | undefined, drawnFor?: string) =>
    whose(
      scope.withRequestScope(() =>
        owners.currentActor(
          casa.request('/', form, ORIGIN, {
            ...(drawnFor && { 'x-finder-profile': drawnFor }),
          }),
        ),
      ),
    )
  expect(await asks(undefined, 'teo')).toBe('refused: other_profile')
  expect(await asks({}, 'teo')).toBe('refused: other_profile')
  expect(await asks({})).toBe('refused: other_profile')
  expect(await asks({}, 'iara')).toBe('iara')
})

test('the menu there has the faces of that Casa alone, and goes to its page', async () => {
  const { casa, owners, pin, browser } = await casaSite(useFixture())
  await pin('bruno', PIN)
  await casa.page('teo')
  const faces = await casa.asks(owners.openableFaces)
  expect(faces?.own).toBeNull()
  expect(faces?.households.map(({ id }) => id)).toEqual([CASA])
  const shown = faces?.households[0]?.faces ?? []
  expect(shown.map(({ person }) => person).toSorted()).toEqual([
    'bruno',
    'iara',
    'teo',
    'vera',
  ])
  expect(shown.find(({ person }) => person === 'bruno')?.pin).toBe(true)
  expect(await browser().asks(owners.openableFaces)).toBeNull()
  expect(await changeCasaProfile({ person: 'iara' })).toEqual({
    href: '/perfis?pessoa=iara',
  })
})

test('it plays the videos of the Casa and of the profile open, and no other’s', async () => {
  const { casa, scope } = await casaSite(useFixture())
  const { serveVideo } = await import('./video-proxy')
  const { householdViewer, issueVideo, personViewer } =
    await import('../../server/video-proxy')
  await casa.page('teo')
  const status = async (viewer: string) => {
    const url = 'https://vod.example/film'
    const path = issueVideo({ viewer, url, source: 'addon' })
    const answer = await scope.withRequestScope(() =>
      serveVideo(casa.request(path), path.split('/').at(-1)!),
    )
    return answer.status
  }
  expect(await status(personViewer('iara'))).toBe(403)
  expect(await status(householdViewer('outra-casa'))).toBe(403)
  expect(await status(personViewer('teo'))).toBe(200)
  expect(await status(householdViewer(CASA))).toBe(200)
})
