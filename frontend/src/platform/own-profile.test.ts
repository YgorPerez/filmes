// Who signed in, back in her own profile (#3678): the proof of her PIN, "Esqueci o PIN", the faces she is offered and
// `/voltar`, through the app as in `profile-session.test.ts`.

import { expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { CASA, CHOOSE, PIN, site, whose } from '../../test/profile-site'

test('a login from before her PIN closes when she sets one elsewhere (#3678)', async () => {
  const { vera, pin, owners } = await site(useFixture())
  expect(await vera.inUse()).toBe('vera')
  await pin('vera', PIN)
  expect(await vera.inUse()).toBe('choose')
  expect(await whose(vera.asks(owners.currentOwner))).toBe(CHOOSE)
})

test('the browser where she sets or removes her PIN stays hers (#3678)', async () => {
  const { vera, browser } = await site(useFixture())
  const { serveHouseholdLogin } = await import('./households')
  const { withRequestScope } = await import('./server-env')
  const other = browser()
  await other.signIn()
  const save = async (form: Record<string, string>) => {
    const asked = vera.request('/api/casa/pin', { pessoa: 'vera', ...form })
    const page = await withRequestScope(() => serveHouseholdLogin(asked, 'pin'))
    expect(page.headers.get('location')).toContain('feito=')
    vera.keep(page)
  }
  await save({ pin: PIN })
  expect(await vera.inUse()).toBe('vera')
  expect(await other.inUse()).toBe('choose')
  await save({ pin: '1234' })
  expect(await vera.inUse()).toBe('vera')
  await save({ remover: 'sim' })
  expect(await vera.inUse()).toBe('vera')
  expect(vera.jar.has('local-profile')).toBe(false)
})

test('"Esqueci o PIN" opens her own profile after Google, and only for her (#3678)', async () => {
  const { vera, pin, googleIs, browser } = await site(useFixture())
  await pin('vera', PIN)
  expect(await vera.inUse()).toBe('choose')
  const forgot = async () => vera.send(vera.request('/auth/pin', {}))
  const at = (page: Response) => page.headers.get('location')
  const arrives = async () => vera.visit(vera.back(await forgot()))
  googleIs('bruno')
  expect(at(await arrives())).toBe('/voltar?ir=%2F&recusa=conta')
  expect(await vera.inUse()).toBe('choose')
  googleIs('vera')
  // Given up on Google's page.
  const state = new URL(at(await forgot())!).searchParams.get('state')
  expect(at(await vera.visit(`/auth/callback?state=${state}`))).toContain(
    'recusa=google',
  )
  expect(await vera.inUse()).toBe('choose')
  expect(at(await arrives())).toBe('/voce/perfil?feito=google#pin')
  expect(await vera.inUse()).toBe('vera')
  // Also from another's profile, and the PIN is still what it was.
  await vera.open('iara')
  expect((await vera.open('vera')).status).toBe(403)
  await arrives()
  expect(await vera.inUse()).toBe('vera')

  // Begun in one login, it opens nothing in another; nor from another site.
  const begun = await forgot()
  await vera.signIn()
  vera.jar.delete('local-profile')
  expect(at(await vera.visit(vera.back(begun)))).toBe(
    '/confirmar?recusa=expirou',
  )
  expect(await vera.inUse()).toBe('choose')
  const elsewhere = vera.request('/auth/pin', {}, 'https://elsewhere.example')
  expect((await vera.send(elsewhere)).status).toBe(403)
  const nobody = browser()
  expect(at(await nobody.send(nobody.request('/auth/pin', {})))).toBe('/entrar')
})

test('the face in the bar changes the profile, and says why when it does not (#3678)', async () => {
  const { vera, pin } = await site(useFixture())
  const { changeSiteProfile } = await import('#/content/profile-change')
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  const posts = (send: (asked: Request) => Promise<Response>) =>
    vi.stubGlobal('fetch', async (path: string, { body }: RequestInit) =>
      send(vera.request(path, Object.fromEntries(body as URLSearchParams))),
    )
  posts(vera.send)
  const change = changeSiteProfile('/diario?mes=2026-11')
  const own = { person: 'vera', own: true }
  expect(await change({ person: 'iara', household: CASA })).toEqual({
    href: '/',
  })
  expect(await vera.inUse()).toBe('iara')
  // Back to her own only with the PIN, then to the page she asked for.
  expect(await change(own)).toEqual({ error: 'pin' })
  expect(await change(own, '0000')).toEqual({ error: 'pin' })
  expect(await vera.inUse()).toBe('iara')
  expect(await change(own, PIN)).toEqual({ href: '/diario?mes=2026-11' })
  expect(await vera.inUse()).toBe('vera')
  // Nobody of her Casas.
  expect(await change({ person: 'nobody' })).toEqual({ error: 'falha' })
  posts(async () => Response.json({ error: 'busy', wait: 61 }, { status: 429 }))
  expect(await change(own, PIN)).toEqual({ error: 'limite', wait: 61 })
  posts(async () => Response.json({}, { status: 401 }))
  expect(await change(own, PIN)).toEqual({ href: '/entrar' })
})

test('a page of hers opens by /voltar in her own profile alone (#3678)', async () => {
  const { vera, pin, owners } = await site(useFixture())
  const { Route } = await import('#/routes/voltar')
  const { ownerView } = await import('#/content/owner')
  const loader = Route.options.loader as unknown as (page: {
    context: { owner: ReturnType<typeof ownerView> }
    location: { searchStr: string }
  }) => object
  const opens = async (asks = '?ir=%2Fdiario') => {
    const owner = ownerView(await vera.asks(owners.currentActor))
    try {
      const context = { owner }
      return loader({ context, location: { searchStr: asks } })
    } catch (left) {
      return (left as { options: { href: string } }).options.href
    }
  }
  expect(await opens()).toBe('/diario')
  expect(await opens('?ir=//elsewhere.example')).toBe('/')
  await vera.open('iara')
  expect(await opens('?ir=%2Fdiario&recusa=conta')).toEqual({
    name: 'Iara',
    to: '/diario',
    refusal: 'conta',
  })
  // Closed by a PIN: no page at all, only the picker.
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  vera.jar.delete('local-profile')
  expect(await whose(vera.asks(owners.currentActor))).toBe(CHOOSE)
  vera.jar.clear()
  expect(await opens()).toMatch(/^\/entrar/)
})

test('the faces offered are of who signed in, in any profile and in none (#3678)', async () => {
  const { vera, pin, owners, browser } = await site(useFixture())
  const faces = async () => (await vera.asks(owners.openableFaces))!
  const people = (found: Awaited<ReturnType<typeof faces>>) =>
    found.households.flatMap((h) => h.faces.map((f) => f.person)).toSorted()
  const hers = await faces()
  expect(hers.own!.person).toBe('vera')
  expect(people(hers)).toEqual(['bruno', 'iara', 'teo', 'vera'])
  // Whoever holds the browser learns what the menu draws, and nothing else.
  const drawn = ['person', 'name', 'avatar', 'child', 'pin']
  for (const face of hers.households.flatMap((h) => h.faces))
    expect(drawn).toEqual(expect.arrayContaining(Object.keys(face)))
  // The same answer in his profile: not even that it is open.
  await vera.open('bruno')
  expect(await faces()).toEqual(hers)
  await pin('bruno', PIN)
  expect(await vera.inUse()).toBe('choose')
  const closed = await faces()
  expect(closed.own).toEqual(hers.own)
  expect(people(closed)).toEqual(people(hers))
  expect(await browser().asks(owners.openableFaces)).toBeNull()
})
