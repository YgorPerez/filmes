// What closes a profile, or the Casa itself, in a browser that entered with the Casa's password (#3679, spec #3671).
// Its pages while one is open are in `casa-pages.test.ts`.

import { expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { PASSWORD, casaSite } from '../../test/casa-site'
import { HOUR, PIN } from '../../test/profile-site'

test('her PIN opens her, and closes her again after six hours or with another', async () => {
  const { casa, pin, pass } = await casaSite(useFixture())
  await pin('bruno', PIN)
  await casa.page('bruno')
  expect(await casa.inUse()).toBe('none')
  await casa.page('teo')
  const opens = async () => {
    const changed = await casa.post('trocar', { pessoa: 'bruno', pin: PIN })
    expect(changed.status).toBe(200)
    // Nobody's until the page she is sent to.
    expect(await casa.inUse()).toBe('none')
    await casa.page('bruno')
    expect(await casa.inUse()).toBe('bruno')
  }
  await opens()
  // A wrong one leaves who was there.
  await casa.post('trocar', { pessoa: 'bruno', pin: '0000' })
  expect(await casa.inUse()).toBe('bruno')
  pass(6 * HOUR + 1)
  expect(await casa.inUse()).toBe('none')

  await opens()
  // The same number again is another PIN.
  await pin('bruno', PIN)
  expect(await casa.inUse()).toBe('none')
  await pin('bruno', null)
  expect(await casa.inUse()).toBe('none')
})

test('closing the browser ends the proof of a PIN, and not the Casa', async () => {
  const { casa, pin, owners } = await casaSite(useFixture())
  await pin('bruno', PIN)
  const types = async () => {
    expect(
      (await casa.post('trocar', { pessoa: 'bruno', pin: PIN })).status,
    ).toBe(200)
    await casa.page('bruno')
    expect(await casa.inUse()).toBe('bruno')
  }
  await casa.page('teo')
  await types()
  // What the browser keeps when it closes: only cookies with an age.
  const closes = () => casa.jar.delete('finder_casa_aberta')
  closes()
  expect(await casa.inUse()).toBe('none')
  // The Casa is open, and asks for the PIN.
  expect((await casa.asks(owners.openableFaces))?.households).toHaveLength(1)
  expect(await casa.login()).toBe('/perfis?pessoa=bruno')
  expect((await casa.page('bruno'))?.locked).toMatchObject({ person: 'bruno' })
  // Typed again, it stands until she closes it again.
  await types()
  expect(await casa.inUse()).toBe('bruno')
  closes()
  expect(await casa.inUse()).toBe('none')

  // One without a PIN is as she left it.
  await casa.page('teo')
  closes()
  expect(await casa.inUse()).toBe('teo')
})

test('who signs in there and out again finds nobody open', async () => {
  const { casa, pin, owners } = await casaSite(useFixture())
  await pin('bruno', PIN)
  await casa.page('teo')
  await casa.post('trocar', { pessoa: 'bruno', pin: PIN })
  await casa.page('bruno')
  await casa.signIn()
  expect(await casa.inUse()).toBe('vera')
  await casa.send(casa.request('/auth/logout', {}))
  expect(await casa.inUse()).toBe('none')
  // Still in the Casa, on who is watching, and the PIN is asked again.
  expect(await casa.login()).toBe('/perfis')
  expect((await casa.asks(owners.openableFaces))?.households).toHaveLength(1)
  expect((await casa.page('bruno'))?.locked).toMatchObject({ person: 'bruno' })
})

test('a PIN she creates closes what was open without one', async () => {
  const { casa, pin } = await casaSite(useFixture())
  await casa.page('vera')
  expect(await casa.inUse()).toBe('vera')
  await pin('vera', PIN)
  expect(await casa.inUse()).toBe('none')
})

test('whoever leaves the Casa is closed, also when she is back', async () => {
  const { casa, leave, join } = await casaSite(useFixture())
  await casa.page('iara')
  expect(await casa.inUse()).toBe('iara')
  await leave('iara')
  await join('iara')
  expect(await casa.inUse()).toBe('none')
  await casa.page('iara')
  expect(await casa.inUse()).toBe('iara')
  await leave('iara')
  await casa.page('iara')
  expect(await casa.inUse()).toBe('none')
})

test('a new password of the Casa ends it, and so does leaving the Casa', async () => {
  const { casa, enters, browser, password, owners } =
    await casaSite(useFixture())
  const other = await enters(browser())
  await casa.page('teo')
  await other.page('iara')
  await other.post('sair', {})
  expect(await other.inUse()).toBe('none')
  expect(await casa.inUse()).toBe('teo')
  // The same words again are another password.
  await password(PASSWORD)
  expect(await casa.inUse()).toBe('none')
  await casa.page('teo')
  expect(await casa.inUse()).toBe('none')
  expect(await casa.asks(owners.openableFaces)).toBeNull()
})

test('the login of a closed profile goes once to who is watching', async () => {
  const { casa, pin } = await casaSite(useFixture())
  // Nobody was open: the login is the login.
  expect(await casa.login()).toBeNull()
  await casa.page('vera')
  expect(await casa.login()).toBeNull()
  await pin('vera', PIN)
  expect(await casa.inUse()).toBe('none')
  expect(await casa.login('/entrar?recusa=expirou')).toBeNull()
  expect(await casa.login()).toBe('/perfis?pessoa=vera')
  expect((await casa.page('vera'))?.locked).toMatchObject({ person: 'vera' })
  expect(await casa.login()).toBeNull()
})
