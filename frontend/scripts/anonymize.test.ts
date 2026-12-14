// The anonymization of `pnpm anon:copy` (#1005), one document and one
// import file at a time: what she wrote becomes "Texto de teste N.", who
// she is becomes made-up words, and what opens something goes.
import { expect, test } from 'vite-plus/test'
import { zipStored, Zip } from '@filmes/engine'
import {
  Anonymizer,
  collectImportIdentities,
  collectPerson,
  FAKE_DOMAIN,
  FreeText,
  Identities,
} from './anonymize.ts'

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (body: Uint8Array) => new TextDecoder().decode(body)

/** An anonymizer that knows Zuleica (her slug, her name, her e-mail). */
function anonymizer() {
  const identities = new Identities()
  collectPerson(
    identities,
    'people/zuleica.md',
    [
      '---',
      'name: Zuleica Tavares',
      'aliases: [Zuzu, Zu]',
      'email: zuleica@exemplo.org',
      'owner: true',
      'letterboxd:',
      '  username: zuleicafilmes',
      'accounts:',
      '  - login: zuleicalogin',
      '---',
      '',
    ].join('\r\n'),
  )
  identities.seal()
  return new Anonymizer(identities, new FreeText())
}

const doc = (a: Anonymizer, path: string, text: string) => {
  const out = a.document({ path, body: encode(text) })
  return out && { path: out.path, text: decode(out.body) }
}

const NAMES = /zuleica|tavares|zuzu|zuleicafilmes|zuleicalogin/iu

test('a Pessoa’s document names none of her words, and her statements become test texts', () => {
  const a = anonymizer()
  const out = doc(
    a,
    'people/zuleica.md',
    [
      '---',
      'name: Zuleica Tavares',
      'email: zuleica@exemplo.org',
      '---',
      '',
      '- 2026-11-20 · gosta de terror · "adoro Zuleica" · editado 2026-11-21',
      '- 2026-11-20 · nunca mais',
      '',
    ].join('\n'),
  )!
  expect(out.path).not.toMatch(NAMES)
  expect(out.text).not.toMatch(NAMES)
  expect(out.text).toContain(`dono-1@${FAKE_DOMAIN}`)
  expect(out.text).toContain('"Texto de teste 1." · editado 2026-11-21')
  expect(a.identities.leftovers(out.text)).toBe(0)
})

test('what she thought of a watch is a test text, on the line it was (#1744)', () => {
  const a = anonymizer()
  const out = doc(
    a,
    'people/zuleica.md',
    [
      '---',
      'name: Zuleica Tavares',
      '---',
      '## Já vistos',
      '- 2026-11-20 · diário · Cais (tt9000401) · nota 4 · visto em 2026-11-18 · spoiler · achou "Vi com a \\"Zu\\",\\nsegredo." · diário 2026-11-20-1',
      '',
    ].join('\n'),
  )!
  expect(out.text).not.toContain('segredo')
  expect(out.text).toContain(
    'spoiler · achou "Texto de teste 1." · diário 2026-11-20-1',
  )
  expect(a.identities.leftovers(out.text)).toBe(0)
})

test('a Diário entry’s body is one test text, an empty one stays, and the free keys go too', () => {
  const a = anonymizer()
  const entry = doc(
    a,
    'diary/zuleica/1.md',
    '---\nfilm: tt1\nnote: linda\n---\n\nAmei.\n',
  )!.text
  expect(entry).toContain('note: Texto de teste 1.')
  expect(entry.endsWith('Texto de teste 2.\n')).toBe(true)
  expect(
    doc(a, 'comments/diary/1/a.md', '---\nby: zuleica\n---\n')!.text,
  ).not.toMatch(NAMES)
  // A body with no frontmatter, and a mark the engine reads.
  expect(doc(a, 'notes/x.md', 'Zuleica viu.')!.text).not.toMatch(NAMES)
  expect(a.free.fake('nunca mais')).toBe('nunca mais')
  expect(a.free.fake('linda')).toBe('Texto de teste 1.')
})

test('a Lista’s title, a JSON document, and the documents that open something', () => {
  const a = anonymizer()
  expect(
    doc(a, 'lists/zuleica/1.md', '---\ntitle: Da Zuleica\nitems: []\n---\n')!
      .text,
  ).toContain('title: Texto de teste 1.')
  const json = doc(
    a,
    'programs/zuleica.json',
    JSON.stringify({
      zuleica: [{ name: 'Zuleica', comment: 'oi', n: 1, x: null }],
    }),
  )!
  expect(json.text).not.toMatch(NAMES)
  const parsed = JSON.parse(json.text) as Record<string, unknown>
  expect(Object.values(parsed)).toEqual([
    [{ name: expect.any(String), comment: 'Texto de teste 2.', n: 1, x: null }],
  ])
  expect(doc(a, 'other.txt', 'zuleica@exemplo.org')!.text).toBe(
    `dono-1@${FAKE_DOMAIN}`,
  )
  expect(doc(a, 'push/zuleica.json', '{}')).toBeNull()
  expect(doc(a, 'stremio/zuleica.json', '{}')).toBeNull()
  // A quoted statement in a Session's Evidence.
  expect(a.text('Zuleica disse "que lindo"')).toMatch(
    /^\p{Lu}\p{L}+ disse "Texto de teste 3\."$/u,
  )
})

test('an import keeps its columns: names replaced, what she wrote a test text, where she lives blank', () => {
  const a = anonymizer()
  const csv = [
    '\uFEFFDate,Name,Year,Review,Location,Username',
    '2026-11-20,"Filme, o",2020,"Ótimo ""filme""",Recife,zuleicafilmes',
    '2026-11-21,Outro,2021,,Recife,zuleicafilmes',
    '',
  ].join('\r\n')
  const out = decode(
    a.document({ path: 'imports/zuleica/reviews.csv', body: encode(csv) })!
      .body,
  )
  // The decoder drops the BOM: the header comes first.
  expect(out.startsWith('Date,Name')).toBe(true)
  expect(out).toContain('\r\n')
  expect(out).toContain('"Filme, o",2020,Texto de teste 1.,,')
  expect(out).toContain('Outro,2021,,,')
  expect(out).not.toMatch(NAMES)
})

test('an import’s JSON, feed, ZIP and plain text', () => {
  const a = anonymizer()
  const file = (name: string, text: string) =>
    decode(a.importFile(name, encode(text)))
  expect(
    JSON.parse(
      file(
        'watched.json',
        JSON.stringify([{ comment: 'oba', user: 'Zuleica' }]),
      ),
    ),
  ).toEqual([
    { comment: 'Texto de teste 1.', user: expect.not.stringMatching(NAMES) },
  ])
  expect(file('broken.json', 'Zuleica {')).not.toMatch(NAMES)
  expect(
    file('rss.xml', '<item><description>Zuleica amou</description></item>'),
  ).toBe('<item><description></description></item>')
  expect(file('notes.txt', 'Zuleica')).not.toMatch(NAMES)
  const zip = zipStored([
    {
      name: 'zuleica/ratings.csv',
      content: encode('Name,Year\nZuleica,2020\n'),
    },
  ])
  const members = new Zip(Buffer.from(a.importFile('x.zip', zip))).members()
  expect(members.map((m) => m.name)).not.toEqual(['zuleica/ratings.csv'])
  expect(decode(members[0]!.read())).not.toMatch(NAMES)
})

test('an import file says who she is: a profile address, an e-mail, an identity column, a JSON user', () => {
  const identities = new Identities()
  const collect = (name: string, text: string) =>
    collectImportIdentities(identities, name, encode(text))
  collect(
    'diary.csv',
    'https://letterboxd.com/film/x/ https://trakt.tv/users/quiteria quiteria@exemplo.org',
  )
  collect(
    'profile.csv',
    'Date,Username,Given Name\n2026,quiteriaboxd,Quitéria\n',
  )
  collect(
    'user.json',
    JSON.stringify({
      user: { username: 'quiteriatrakt', ids: { slug: 'quiteriaslug' } },
      films: [{ name: 'not a user' }],
    }),
  )
  collect('broken.json', '{ quiteria')
  collectImportIdentities(
    identities,
    'export.zip',
    zipStored([
      { name: 'a.csv', content: encode('Username,Name\nquiteriazip,x\n') },
    ]),
  )
  collect(`addr.txt`, `x@${FAKE_DOMAIN}`)
  identities.addEmail('')
  identities.seal()
  const text =
    'quiteria quiteriaboxd Quitéria quiteriatrakt quiteriaslug quiteriazip film notauser'
  const out = identities.replace(text)
  for (const word of [
    'quiteria',
    'quiteriaboxd',
    'Quitéria',
    'quiteriatrakt',
    'quiteriaslug',
    'quiteriazip',
  ])
    expect(out.split(' ')).not.toContain(word)
  expect(out).toContain('film notauser')
  expect(identities.email('quiteria@exemplo.org')).toMatch(/^conta-1@/u)
  expect(identities.email('outra@exemplo.org')).toBe(`email-1@${FAKE_DOMAIN}`)
  expect(identities.email(`x@${FAKE_DOMAIN}`)).toBe(`x@${FAKE_DOMAIN}`)
})

test('with no one to hide, the text stays, but an e-mail still goes', () => {
  const identities = new Identities()
  collectPerson(identities, 'people/a.md', 'no frontmatter')
  collectPerson(identities, 'people/b.md', '---\n- a list\n---\n')
  identities.seal()
  expect(identities.replace('Bom dia, a@b.org')).toBe(
    `Bom dia, email-1@${FAKE_DOMAIN}`,
  )
  expect(identities.leftovers('a@b.org Bom dia')).toBe(1)
})
