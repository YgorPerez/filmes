import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { recommendSession } from '@filmes/engine'
import type { SessionView } from '@filmes/finder/session-view'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvCasa, tvOrigin } from '../../test/finder'

// The Sessões of a Casa on its TV and phone (#2156): the device reads the
// Sessão's view model, the one the web's Cartaz reads, as the Casa.

async function casaSessions(fixture: Fixture) {
  const device = await pairedDevice(fixture)
  // Its own folder: the auth pool keeps the file open, which Windows
  // will not delete with the fixture.
  const auth = mkdtempSync(join(tmpdir(), 'filmes-auth-'))
  vi.stubEnv('AUTH_DATABASE_PATH', join(auth, 'auth.sqlite'))
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    try {
      rmSync(auth, { recursive: true, force: true })
    } catch {
      // Still open on Windows: the system's temp cleanup takes it.
    }
  })
  const call = async (action: string, body: object) =>
    device.api(action, device.deviceToken, body)
  const read = async (body: object) =>
    (await (await call('sessao-ler', body)).json()) as SessionView
  return { ...device, fixture, call, read }
}

test('Finder TV: lists its Casa’s open Sessões and reads one as the Casa, with no Evidence', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session } = (await opened.json()) as { session: string }
  expect(await (await call('sessoes', {})).json()).toMatchObject({
    sessions: [{ id: session }],
  })
  const view = await read({ session })
  expect(view).toMatchObject({
    id: session,
    open: true,
    canConfirm: true,
    members: [
      { person: 'bruno', name: 'Bruno', voted: false },
      { person: 'iara', name: 'Iara', voted: false },
    ],
  })
  expect(view.cards.length).toBeGreaterThan(0)
  for (const card of view.cards) {
    expect(card).not.toHaveProperty('predicted')
    expect(card).not.toHaveProperty('seen')
    expect(card).not.toHaveProperty('lines')
  }
  expect(view.invite?.code).toMatch(/^[A-Z2-9]{6}$/)
  expect(view.invite?.url).toContain('/participar?')
  expect(await read({ session, revision: view.revision })).toEqual({
    same: true,
  })
})

test('Finder TV: once it confirms Hoje é este, the Sessão closes the Votos and the invite', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session, films } = (await opened.json()) as {
    session: string
    films: { id: string }[]
  }
  const before = await read({ session })
  const film = films[0]!.id
  expect((await call('hoje', { session, film })).status).toBe(200)
  const after = await read({ session, revision: before.revision })
  expect(after.tonight).toMatchObject({ film, confirmed: true })
  expect(after).not.toHaveProperty('invite')
  expect(after).not.toHaveProperty('canConfirm')
})

test('Finder TV: a Sessão the web opened for the Casa is read, but not its to confirm; one outside the Casa is refused without unpairing', async () => {
  const { call, read, engine } = await casaSessions(useFixture())
  const owner = { owner: 'bruno' }
  const web = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'], household: tvCasa }),
    owner,
  )
  const elsewhere = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    owner,
  )
  if (web.exitCode !== 0 || elsewhere.exitCode !== 0) throw new Error('open')
  const view = await read({ session: web.output.session.id })
  expect(view.members.map((m) => m.person)).toEqual(['bruno', 'iara'])
  expect(view).not.toHaveProperty('canConfirm')
  const refused = await call('sessao-ler', {
    session: elsewhere.output.session.id,
  })
  expect(refused.status).toBe(400)
  expect((await call('sessao-ler', {})).status).toBe(400)
})
