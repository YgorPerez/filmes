// @vitest-environment happy-dom
import { gzipSync } from 'node:zlib'
import { expect, test, vi } from 'vite-plus/test'
import {
  guestImportSubmit,
  importActionSubmit,
  quickReactionImportSubmit,
  restoreSubmit,
} from './import-actions'
import { animeNumbers, csvPreviewRequest, parseImport } from './import-form'

const partial =
  '{"user":{"name":"private"},"messages":["private"],"activity":[]}'

test.each([
  partial,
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
    'Title,Year',
    '<myanimelist/>',
  ])
    expect(animeNumbers(source)).toBeNull()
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
      text: partial,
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
