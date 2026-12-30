import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { askLanguage } from './ask-language.ts'

const cases: {
  name: string
  asking: Parameters<typeof askLanguage>[1]
  files: Parameters<typeof askLanguage>[0]
  message?: string
  /** By label. */
  languages?: Record<string, string | undefined>
}[] = [
  {
    name: 'the languages of the files, once each, the original first',
    asking: { list: ['de'], original: ['en'] },
    files: [{ audio: ['hi'] }, { audio: ['en', 'hi'] }, { audio: ['es-419'] }],
    message:
      'Não achamos este título com áudio em alemão. Quer assistir em outro idioma, só neste título?',
    languages: { 'Inglês (original)': 'en', Hindi: 'hi', Espanhol: 'es' },
  },
  {
    name: 'several languages of hers, and none of them is offered',
    asking: { list: ['pt-BR', 'it', 'de'], original: ['ko'], episode: true },
    files: [{ audio: ['de', 'en'] }],
    message:
      'Não achamos este episódio com áudio em português, italiano ou alemão. Quer assistir em outro idioma, só neste episódio?',
    languages: { Inglês: 'en' },
  },
  {
    name: 'Original is the language of the title',
    asking: { list: ['original', 'de'], original: ['ja'] },
    files: [{ audio: ['en'] }],
    message:
      'Não achamos este título com áudio em japonês ou alemão. Quer assistir em outro idioma, só neste título?',
    languages: { Inglês: 'en' },
  },
  {
    name: 'Original that nobody knows',
    asking: { list: ['original', 'de'] },
    files: [{ audio: ['en'] }],
    message:
      'Não achamos este título com áudio em alemão ou no idioma original. Quer assistir em outro idioma, só neste título?',
    languages: { Inglês: 'en' },
  },
  {
    name: 'a file that names no language, or whose English is a guess, is any language',
    asking: { list: ['original'] },
    files: [{ audio: ['en'], assumedAudio: true }, { audio: ['und'] }, {}],
    message:
      'Não achamos este título com áudio no idioma original. Quer assistir em outro idioma, só neste título?',
    languages: { 'Assistir em outro idioma': undefined },
  },
  {
    name: 'guessed English counts on a title made in English',
    asking: { list: ['de'], original: ['en'] },
    files: [{ audio: ['en'], assumedAudio: true }],
    message:
      'Não achamos este título com áudio em alemão. Quer assistir em outro idioma, só neste título?',
    languages: { 'Inglês (original)': 'en' },
  },
  {
    name: 'one file in her language did not open',
    asking: { list: ['de'], tried: 1 },
    files: [{ audio: ['fr'] }, {}],
    message:
      'Tentamos 1 fonte deste título com áudio em alemão e nenhuma abriu. Quer assistir em outro idioma, só neste título?',
    languages: { Francês: 'fr', 'Assistir em outro idioma': undefined },
  },
  {
    name: 'several did not open',
    asking: { list: ['de', 'it'], episode: true, tried: 3 },
    files: [{ audio: ['fr'] }],
    message:
      'Tentamos 3 fontes deste episódio com áudio em alemão ou italiano e nenhuma abriu. Quer assistir em outro idioma, só neste episódio?',
    languages: { Francês: 'fr' },
  },
  {
    name: 'several did not open, with the converter down (#5131)',
    asking: { list: ['de'], episode: true, tried: 2, converter: 'down' },
    files: [{ audio: ['fr'] }],
    message:
      'Tentamos 2 fontes deste episódio com áudio em alemão e nenhuma abriu. O conversor do Real-Debrid está fora do ar: tente de novo em alguns minutos. Quer assistir em outro idioma, só neste episódio?',
    languages: { Francês: 'fr' },
  },
  {
    name: 'a file restriction takes precedence over a pending converter check',
    asking: {
      list: ['en', 'pt'],
      tried: 2,
      restricted: true,
      converter: 'late',
    },
    files: [{ audio: ['fr'] }],
    message:
      'O serviço de debrid bloqueou pelo menos um arquivo. Nenhuma das fontes disponíveis nos seus idiomas abriu. Quer assistir em outro idioma, só neste título?',
    languages: { Francês: 'fr' },
  },
  {
    name: 'nothing but hers is left',
    asking: { list: ['de'] },
    files: [{ audio: ['de'] }],
  },
  { name: 'no file at all', asking: { list: ['de'] }, files: [] },
]

for (const { name, asking, files, message, languages } of cases)
  void test(name, () => {
    const asks = askLanguage(files, asking)
    assert.equal(asks?.message, message)
    assert.deepEqual(
      asks && Object.fromEntries(asks.languages.map((l) => [l.label, l.code])),
      languages,
    )
    assert.deepEqual(
      asks?.languages.map(({ label }) => label),
      languages && Object.keys(languages),
    )
  })
