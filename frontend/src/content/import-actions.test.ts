// @vitest-environment happy-dom
import { gzipSync } from 'node:zlib'
import { expect, test, vi } from 'vite-plus/test'
import {
  guestImportSubmit,
  importActionSubmit,
  quickReactionImportSubmit,
  restoreSubmit,
} from './import-actions'
import {
  animeNumbers,
  csvPreviewRequest,
  csvUpload,
  genericUpload,
  parseImport,
} from './import-form'

const partial =
  '{"user":{"name":"private"},"messages":["private"],"activity":[]}'

test.each([
  partial,
  'T\u00edtulo\r\nMar\u00e9 Baixa\r\n' + partial,
  '\u0001' + partial,
  '{"movies":[' + partial + '],"movies":[]}',
  '{"anime":[{"\\u006dessages":["private"]}]}',
  new Uint8Array([0xff, ...new TextEncoder().encode(partial)]),
  new Uint8Array(Buffer.from('\uFEFF' + partial, 'utf16le')),
  '[' + partial + ']',
  '{"movies":[' + partial + ']}',
  '{"shows":[' + partial + ']}',
  '[{"id":{"tvdb":1}},' + partial + ']',
  '{"wrapper":' + partial + '}',
  new Uint8Array(gzipSync(partial)),
  '<myanimelist><manga/></myanimelist>' + partial,
])(
  'a partial AniList download cannot leave the generic pickers under another extension',
  async (content) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    for (const submit of [
      importActionSubmit,
      guestImportSubmit,
      quickReactionImportSubmit,
    ]) {
      const form = new FormData()
      form.set('arquivo', new File([content], 'private.csv'))
      const result = await submit('/importar/bruno/acao?de=outro', form, {
        fetch,
      })
      expect(result).toMatchObject({
        to: expect.stringContaining('erro=origem'),
      })
    }
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('the JSON filter refuses partial and overflowing exports and leaves unrelated files alone', () => {
  for (const json of [
    partial,
    '{"user":{"score_type":1e400},"lists":[]}',
    '{"lists":[{"series_type":0,"progress":1e400}]}',
    '{"lists":[{"series_type":0,"score":1e400}]}',
  ])
    expect(animeNumbers(json)).toBe(false)
  for (const source of [
    '{"movies":[],"anime":[]}',
    '[{"id":{"tvdb":1},"seasons":[]}]',
    'Title,Year',
    '<myanimelist/>',
  ])
    expect(animeNumbers(source)).toBeNull()
})

test.each(['utf8', 'latin1'] as const)(
  'CSV distinguishes title punctuation from account records in %s',
  (encoding) => {
    const text = 'T\u00edtulo\r\n[REC]'
    const encode = (source: string) =>
      new Uint8Array(Buffer.from(source, encoding))
    expect(csvUpload(encode(text))).toBe(text)
    expect(genericUpload(encode(text))).toBe(true)
    for (const record of [
      partial,
      JSON.stringify(partial),
      JSON.stringify(JSON.parse(partial), null, 2),
    ]) {
      const bytes = encode(text + '\r\n' + record)
      expect(csvUpload(bytes)).toBeNull()
      expect(genericUpload(bytes)).toBe(false)
    }
  },
)

test('a Windows-1252 title column works for both generic upload and CSV mapping', () => {
  const text = 'T\u00edtulo\r\nMar\u00e9 Baixa'
  const bytes = new Uint8Array(Buffer.from(text, 'latin1'))
  expect(genericUpload(bytes)).toBe(true)
  expect(csvUpload(bytes)).toBe(text)
  expect(
    genericUpload(
      new Uint8Array(Buffer.from(text + '\r\n' + partial, 'latin1')),
    ),
  ).toBe(false)
})

test('the generic picker keeps CSV spreadsheets and recognized backups', () => {
  for (const source of [
    'Título\nCais',
    '{"movies":[],"anime":[]}',
    '[{"id":{"tvdb":1}}]',
    '{"shows":[{"show":{"ids":{"imdb":"tt9050701"}},"user_rating":8}]}',
  ]) {
    expect(genericUpload(new TextEncoder().encode(source))).toBe(true)
  }
  expect(
    genericUpload(
      new Uint8Array(Buffer.from('Título;Ano\nCais;2025', 'latin1')),
    ),
  ).toBe(true)
  expect(genericUpload(new Uint8Array([80, 75, 3, 4]))).toBe(true)
})

test.each([partial, new Uint8Array(gzipSync(partial))])(
  'restore refuses an account export disguised as a ZIP before upload',
  async (content) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const form = new FormData()
    form.set('pacote', new File([content], 'export.zip'))
    expect(
      await restoreSubmit('/meus-dados/restaurar', form, { fetch }),
    ).toMatchObject({
      to: expect.stringContaining('restauro-erro=nao-e-pacote'),
    })
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('a renamed account file is refused by both CSV request readers', async () => {
  const mapping = { kind: 'seen', title: 'Título' }
  expect(() =>
    csvPreviewRequest({
      person: 'bruno',
      original: 'lista.csv',
      text: '\n  ' + partial,
      mapping,
    }),
  ).toThrow('CSV preview request required')
  const form = new FormData()
  form.set('acao', 'csv')
  form.set('tipo', 'vistos')
  form.set('col-titulo', 'Título')
  form.set('arquivo', new File([partial], 'lista.csv'))
  expect(await parseImport(form)).toBe('arquivo')
})
