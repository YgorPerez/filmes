// @vitest-environment happy-dom
import { expect, test, vi } from 'vite-plus/test'
import {
  guestImportSubmit,
  importActionSubmit,
  quickReactionImportSubmit,
} from './import-actions'
import { animeNumbers } from './import-form'

const partial =
  '{"user":{"name":"private"},"messages":["private"],"activity":[]}'

test('a partial AniList download cannot leave the generic pickers under another extension', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  for (const submit of [
    importActionSubmit,
    guestImportSubmit,
    quickReactionImportSubmit,
  ]) {
    const form = new FormData()
    form.set('arquivo', new File([partial], 'private.csv'))
    const result = await submit('/importar/bruno/acao?de=outro', form, {
      fetch,
    })
    expect(result).toMatchObject({ to: expect.stringContaining('erro=origem') })
  }
  expect(fetch).not.toHaveBeenCalled()
})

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
