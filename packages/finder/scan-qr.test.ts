import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { scanOutcome, scannedPlace } from './scan-qr.ts'

const origin = 'https://finder.temestudo.cloud'
const session = '/participar?sessao=2026-11-20-noite&chave=' + 'a'.repeat(43)
const admin =
  '/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs'

void test('the TV sign-in and an approval open on the site, with the code in the address', () => {
  for (const path of ['/tv?codigo=ABCDEFGH', admin])
    assert.deepEqual(scannedPlace(origin + path, origin), {
      opens: 'site',
      path,
    })
})

void test('Conectar celular and the Sessão open in the app', () => {
  assert.deepEqual(scannedPlace(origin + '/controle?codigo=JKLMNPQR', origin), {
    opens: 'control',
    code: 'JKLMNPQR',
  })
  // The Dono's QR, and a Presente's own link.
  for (const path of [session, session + '&presente=teo'])
    assert.deepEqual(scannedPlace(origin + path, origin), {
      opens: 'session',
      path,
    })
})

void test('any other QR is refused, one of another site above all', () => {
  for (const text of [
    'https://example.org/tv?codigo=ABCDEFGH',
    'https://finder.temestudo.cloud.example.org' + session,
    'http://finder.temestudo.cloud' + session,
    'finder:/' + session,
    origin + '/',
    origin + '/filme/tt9000102',
    origin + '/como-foi/noite/iara?chave=20261221.' + 'b'.repeat(43),
    'WIFI:S:casa;T:WPA;P:segredo;;',
    '',
  ])
    assert.equal(scannedPlace(text, origin), null, text)
})

void test('the reading ends in a place, in words, or in nothing when she leaves it', () => {
  const read = (answer: object) => scanOutcome(JSON.stringify(answer), origin)
  assert.deepEqual(
    read({ status: 'read', text: origin + '/tv?codigo=ABCDEFGH' }),
    { place: { opens: 'site', path: '/tv?codigo=ABCDEFGH' } },
  )
  assert.deepEqual(read({ status: 'canceled' }), {})
  const refused = read({ status: 'read', text: 'https://example.org/' })
  assert.match(refused.notice!.title, /não é do Finder/)
  // What the QR says is never repeated on the screen.
  assert.doesNotMatch(JSON.stringify(refused), /example/)
  // Without Play services, and while they still fetch the scanner, the
  // phone's camera reads the same QR.
  for (const status of ['unavailable', 'loading'])
    assert.match(read({ status }).notice!.text, /câmera do celular/)
})
