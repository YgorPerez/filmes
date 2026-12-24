import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { finderQrUrl, readFinderQr, type FinderQr } from './finder-qr.ts'

const origin = 'https://finder.temestudo.cloud'
const key = 'a'.repeat(43)
const kinds: [string, FinderQr][] = [
  ['/tv?codigo=ABCDEFGH', { kind: 'tv', code: 'ABCDEFGH' }],
  ['/controle?codigo=JKLMNPQR', { kind: 'control', code: 'JKLMNPQR' }],
  [
    '/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs',
    {
      kind: 'admin',
      household: 'casa-moreira',
      device: '3f2a9c0d1e4b5a68',
      code: 'ADM-0123ABCDEF',
    },
  ],
  [
    '/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar=EU-0123ABCDEF&perfil=iara#tvs',
    {
      kind: 'admin',
      household: 'casa-moreira',
      device: '3f2a9c0d1e4b5a68',
      code: 'EU-0123ABCDEF',
      person: 'iara',
    },
  ],
  [
    '/participar?sessao=2026-11-20-noite&chave=' + key,
    { kind: 'session', session: '2026-11-20-noite', key },
  ],
]

void test('each Finder QR has one address, which reads back as itself', () => {
  for (const [path, qr] of kinds) {
    assert.equal(finderQrUrl(qr, origin), origin + path)
    assert.deepEqual(readFinderQr(origin + path, origin), { ...qr, path })
  }
})

void test('a fixture build reads the QRs of its own site only', () => {
  const local = 'http://localhost:5182'
  for (const [path] of kinds) {
    assert.equal(readFinderQr(local + path, local)?.path, path)
    assert.equal(readFinderQr(local + path, origin), null)
    assert.equal(readFinderQr(origin + path, local), null)
  }
})

void test('a QR of another site is refused, however close its address', () => {
  for (const [path] of kinds)
    for (const other of [
      'http://finder.temestudo.cloud',
      'https://finder.temestudo.cloud.example.com',
      'https://cinema.temestudo.cloud',
      'https://finder.temestudo.cloud:8443',
      'https://finder.temestudo.cloud@example.com',
      'https://ana@finder.temestudo.cloud',
      'finder:/',
      '',
    ])
      assert.equal(readFinderQr(other + path, origin), null, other + path)
})

void test('a malformed link of the site is refused', () => {
  const admin = '/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar='
  for (const path of [
    '',
    '/',
    '/tv',
    '/tv?codigo=ABCDEFG',
    '/tv?codigo=ABCDEFGHJ',
    '/tv?codigo=abcdefgh',
    // I and O are never in a code.
    '/tv?codigo=ABCDEFGI',
    '/tv?codigo=ABCDEFGH&codigo=JKLMNPQR',
    '/tv?codigo=ABCDEFGH&voltar=/conta',
    '/tv?codigo=ABCDEFGH#x',
    '/tv?codigo=ABCDEFGH\n',
    '/tv/?codigo=ABCDEFGH',
    '/conta/../tv?codigo=ABCDEFGH',
    '/controle?codigo=%41BCDEFGH',
    '/controle',
    admin + 'ADM-0123ABCDEF',
    admin + 'ADM-0123abcdef#tvs',
    admin + 'ADM-0123ABCDE#tvs',
    // The Casa's approval names no Pessoa; the Conta's always does.
    admin + 'ADM-0123ABCDEF&perfil=iara#tvs',
    admin + 'EU-0123ABCDEF#tvs',
    admin + 'EU-0123ABCDEF&perfil=iara&keeper=sim#tvs',
    '/casas/casa-moreira/x?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs',
    '/casas/casa-moreira?aparelho=TV&aprovar=ADM-0123ABCDEF#tvs',
    '/participar?sessao=noite',
    '/participar?sessao=noite&chave=curta',
    '/participar/votar?sessao=noite&chave=' + key,
    '/filme/tt1234567',
  ])
    assert.equal(readFinderQr(origin + path, origin), null, path)
  assert.equal(readFinderQr('Oi, tudo bem?', origin), null)
})

void test('no QR is made that Finder would refuse to read', () => {
  assert.throws(() => finderQrUrl({ kind: 'tv', code: 'ABCDEFGH&x=1' }, origin))
  assert.throws(() =>
    finderQrUrl(
      {
        kind: 'admin',
        household: '../conta',
        device: '3f2a9c0d1e4b5a68',
        code: 'ADM-0123ABCDEF',
      },
      origin,
    ),
  )
})
