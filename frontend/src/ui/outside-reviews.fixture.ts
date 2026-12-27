import type { OutsideReviewView } from '@filmes/finder/outside-reviews'

// Invented reviews for the stories of a title's page (#3833).

const said = (
  id: number,
  author: string,
  text: string,
  fields: Partial<OutsideReviewView> = {},
): OutsideReviewView => ({
  id,
  author,
  url: `https://trakt.tv/comments/${id}`,
  language: 'en',
  day: '2025-03-12',
  rating: null,
  spoiler: false,
  start: null,
  blocks: [{ kind: 'text', runs: [{ text }] }],
  ...fields,
})

export const LONG_REVIEW = said(1, 'Sample Long', '', {
  rating: 8,
  start:
    'The lighthouse is the only thing on screen for ten minutes, and it is enough.\n\nI expected a ghost story. What I got is a film about keeping a job nobody checks…',
  blocks: [
    {
      kind: 'text',
      runs: [
        { text: 'The ' },
        { text: 'lighthouse', strong: true },
        { text: ' is the only thing on screen for ten minutes, and it is ' },
        { text: 'enough', em: true },
        { text: '.' },
      ],
    },
    {
      kind: 'text',
      runs: [
        {
          text: 'I expected a ghost story. What I got is a film about keeping a job nobody checks. The last act turns on one shot. ',
        },
        { text: 'The keeper was never there.', spoiler: 1 },
      ],
    },
    { kind: 'quote', runs: [{ text: '"Log it, and light it."' }] },
    {
      kind: 'text',
      runs: [
        { text: 'More on ' },
        { text: 'the island’s page', href: 'https://example.org/island' },
        { text: '.' },
      ],
    },
  ],
})

export const SPOILER_REVIEW = said(
  2,
  'sample_twist',
  'Nobody lives on that island at all.',
  { spoiler: true },
)

/** Read from the right, though it starts with the film's name. */
export const ARABIC_REVIEW = said(4, 'sample_arabic', '', {
  language: 'ar',
  blocks: [
    {
      kind: 'text',
      runs: [
        {
          text: 'Sand Lighthouse فيلم بطيء عن رجل يحرس الضوء، ولا أحد يأتي ليراه.',
        },
      ],
    },
    { kind: 'quote', runs: [{ text: 'الضوء لا ينام.' }] },
  ],
})

export const OUTSIDE: readonly OutsideReviewView[] = [
  LONG_REVIEW,
  SPOILER_REVIEW,
  said(3, 'sample_portuguese', 'Um filme lento, e cada minuto vale a pena.', {
    language: 'pt',
    rating: 9,
  }),
]
