// The Notas de conteúdo the stories and tests show (#639), as the engine
// gives them: some yes, all no, and a film Does the Dog Die does not know.
import type { ContentNote, ContentNotes } from '@filmes/engine'

const SOURCE = {
  name: 'Does the Dog Die',
  attribution: 'Powered by DoesTheDogDie.com',
  date: '2026-11-20',
} as const

const unclear = (label: string, topic: string): ContentNote => ({
  topic,
  label,
  state: 'unclear',
  yes: 0,
  no: 0,
})

export const NOTES_SOME_YES: ContentNotes = {
  film: 'tt9000104',
  notes: [
    {
      topic: 'a dog dies',
      label: 'um cachorro morre',
      state: 'yes',
      yes: 12,
      no: 2,
    },
    unclear('abuso sexual', 'someone is sexually assaulted'),
    { topic: "there's gore", label: 'gore', state: 'yes', yes: 7, no: 1 },
    {
      topic: 'there are jump scares',
      label: 'sustos',
      state: 'no',
      yes: 0,
      no: 9,
    },
  ],
  source: SOURCE,
  line: null,
  warnings: [],
}

export const NOTES_ALL_NO: ContentNotes = {
  film: 'tt9000105',
  notes: [
    {
      topic: 'a dog dies',
      label: 'um cachorro morre',
      state: 'no',
      yes: 1,
      no: 20,
    },
    unclear('gore', "there's gore"),
    {
      topic: 'there are jump scares',
      label: 'sustos',
      state: 'no',
      yes: 0,
      no: 9,
    },
  ],
  source: SOURCE,
  line: null,
  warnings: [],
}

export const NOTES_NO_DATA: ContentNotes = {
  film: 'tt9000102',
  notes: [
    unclear('um cachorro morre', 'a dog dies'),
    unclear('sustos', 'there are jump scares'),
  ],
  source: null,
  line: 'O Does the Dog Die não conhece este filme.',
  warnings: [],
}
