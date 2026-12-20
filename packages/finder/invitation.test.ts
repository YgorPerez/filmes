import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { guestIntent } from './handoff.ts'
import {
  guestSession,
  invitationStep,
  invitationPath,
  readInvitation,
  type GuestResponse,
} from './invitation.ts'

const base = '/participar?sessao=2026-11-20-noite&chave=' + 'a'.repeat(43)
const view = { path: base, step: '', names: [], version: 1, films: [] }
void test('a Link keeps exactly the invited step and person across the Android handoff', () => {
  for (const step of ['', '/indicar', '/votar', '/perguntas', '/importar']) {
    const path = invitationStep(base, step, 'teo')
    const target = guestIntent('https://finder.temestudo.cloud' + path)
    assert.equal(
      readInvitation(target.split('#')[0]!.replace('intent:', 'finder:')),
      path,
    )
    assert.ok(target.includes('package=cloud.temestudo.finder;'))
    assert.equal(invitationStep(path, ''), base + '&presente=teo')
  }
  const importing =
    invitationStep(base, '/importar', 'teo') + '&inicio=1&de=csv'
  assert.equal(readInvitation('finder:/' + importing), importing)
  assert.equal(invitationStep(importing, ''), base + '&presente=teo')
  const revote = invitationStep(base, '/votar', 'teo') + '&mudar=true'
  assert.equal(readInvitation('finder:/' + revote), revote)
  assert.equal(readInvitation('finder://play/tt1234567'), null)
  assert.equal(readInvitation('finder://participar/../../conta'), null)
  assert.equal(invitationPath(base.replace('participar', 'sessoes')), null)
  assert.equal(invitationPath(base + '&presente=%ZZ'), null)
  assert.equal(invitationPath(base + '&redirect=/admin'), base)
})

void test('leaving a guest session forgets the grant, ignores late results and never signs the Casa out', async () => {
  const sent: object[] = []
  const events: GuestResponse[] = []
  let resolve!: (data: GuestResponse) => void
  const response = new Promise<GuestResponse>((done) => {
    resolve = done
  })
  const connect = () =>
    guestSession(
      async (body) => {
        sent.push(body)
        if (sent.length === 2) return response
        return { view }
      },
      (event) => events.push(event),
    )
  const first = connect()
  await first.post({ code: 'ABCD22' })
  const pending = first.post({ action: 'practice' })
  first.exit()
  resolve({ view })
  await pending
  await first.post({ action: 'vote' })
  await connect().post({ code: 'QQQQ22' })
  assert.deepEqual(sent, [
    { code: 'ABCD22', path: undefined },
    { action: 'practice', path: base },
    { code: 'QQQQ22', path: undefined },
  ])
  assert.deepEqual(events, [{ view }, { view }])
})

void test('expiry drops the guest path, including on retry', async () => {
  const sent: object[] = []
  const access = guestSession(
    async (data) => {
      sent.push(data)
      return sent.length === 1
        ? { view }
        : { error: 'Sessão encerrada', expired: true }
    },
    () => undefined,
  )
  await access.post({ code: 'ABCD22' })
  await access.post({})
  await access.post({})
  assert.deepEqual(sent.at(-1), { path: undefined })
})
