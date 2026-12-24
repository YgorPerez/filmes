import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { guestIntent } from './handoff.ts'
import {
  steps,
  guestSession,
  invitationStep,
  invitationPath,
  readInvitation,
  type GuestResponse,
} from './invitation.ts'

const site = 'https://finder.temestudo.cloud'
const base = '/participar?sessao=2026-11-20-noite&chave=' + 'a'.repeat(43)
const view = { path: base, step: '' as const, names: [], version: 1, films: [] }
void test('a Link keeps exactly the invited step and person across the Android handoff', () => {
  for (const step of steps) {
    const path = invitationStep(base, step, 'teo')
    const target = guestIntent('https://finder.temestudo.cloud' + path)
    assert.equal(
      readInvitation(target.split('#')[0]!.replace('intent:', 'finder:'), site),
      path,
    )
    assert.ok(target.includes('package=cloud.temestudo.finder;'))
    assert.equal(invitationStep(path, ''), base + '&presente=teo')
  }
  const importing =
    invitationStep(base, '/importar', 'teo') + '&inicio=1&de=csv'
  assert.equal(readInvitation('finder:/' + importing, site), importing)
  assert.equal(invitationStep(importing, ''), base + '&presente=teo')
  const revote = invitationStep(base, '/votar', 'teo') + '&mudar=true'
  assert.equal(readInvitation('finder:/' + revote, site), revote)
  assert.equal(readInvitation('finder://play/tt1234567', site), null)
  assert.equal(readInvitation('finder://participar/../../conta', site), null)
  assert.equal(invitationPath(base.replace('participar', 'sessoes')), null)
  assert.equal(invitationPath(base + '&presente=%ZZ'), null)
  assert.equal(invitationPath(base + '&redirect=/admin'), base)
})

void test('the Link da Sessão opens from the site address too, with or without a Presente (#3038)', () => {
  for (const path of [base, base + '&presente=teo'])
    assert.equal(readInvitation(site + path, site), path)
  for (const other of [
    'http://finder.temestudo.cloud',
    'https://finder.temestudo.cloud.example.org',
    'https://finder.temestudo.cloud@example.org',
    'https://cinema.temestudo.cloud',
  ])
    assert.equal(readInvitation(other + base, site), null, other)
  assert.equal(readInvitation(site + '/filme/tt9000102', site), null)
})

void test('a Como foi handoff keeps the dated grant separate from selectable Link identities', () => {
  const path = '/como-foi/noite/iara?chave=20261221.' + 'b'.repeat(43)
  assert.equal(readInvitation('finder:/' + path, site), path)
  assert.equal(readInvitation('finder:/' + path + '&presente=teo', site), null)
  assert.equal(
    readInvitation('finder:/' + path.replace('20261221.', ''), site),
    null,
  )
  assert.equal(invitationPath(path.replace('/iara?', '/iara/enviar?')), null)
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

void test('a Link that did not open is asked once more by itself, and says so; what she does there is not repeated', async () => {
  const events: GuestResponse[] = []
  let sent = 0
  let opens = false
  const guest = guestSession(
    async () => {
      sent++
      if (!opens) throw new Error('no answer')
      return { view }
    },
    (event) => events.push(event),
  )
  await guest.post({ path: base })
  assert.equal(sent, 2)
  assert.equal(events[0] && 'unopened' in events[0], true)
  opens = true
  await guest.post({ path: base })
  opens = false
  await guest.post({ action: 'vote' })
  assert.equal(sent, 4)
  assert.equal(events[2] && 'unopened' in events[2], false)
})
