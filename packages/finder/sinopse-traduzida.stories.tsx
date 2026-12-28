import type { Season } from './client'
import type { PhoneTranslator } from './phone-translator'
import { LONG, Serie } from './serie.stories'
import { find, press as pressing, settles, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'

// The synopses that TMDB has only in English (#4419), on the phone and the TV: translated by themselves where the
// device has the language, and in English, with the way out, where it does not or where it fails.

export default {
  title: 'Title page/Sinopse traduzida',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const english = (number: number) => `The caravan reaches league ${number}.`
const portuguese = (number: number) => `A caravana chega à légua ${number}.`

/** Only the first few are drawn at once: the rest wait for her. */
const seasons: Season[] = LONG.seasons.map((season) => ({
  ...season,
  episodes: season.episodes.map((item) => ({
    ...item,
    synopsis: english(item.number),
    synopsisLanguage: 'en',
  })),
}))

const sent: string[] = []
/** The leagues it was asked for, and what stops each. */
const asked = new Map<number, AbortSignal>()
let waiting: (() => void)[] = []

const device = (
  status: string,
  translate: (text: string) => Promise<string>,
): PhoneTranslator => ({
  available: async () => true,
  open: (text) => void sent.push(text),
  inline: {
    availability: async () => status,
    create: async ({ signal }) => ({
      translate: (text) => {
        asked.set(Number(/\d+/.exec(text)), signal)
        return translate(text)
      },
      destroy: () => undefined,
    }),
  },
})
const answer = async (text: string) => portuguese(Number(/\d+/.exec(text)))
const installed = device('available', answer)
const missing = device('unavailable', answer)
const failing = device('available', () => Promise.reject(new Error('offline')))
/** It answers each only when told to. */
const slow = device('available', async (text) => {
  await new Promise<void>((done) => waiting.push(done))
  return answer(text)
})

const on = (
  translator: PhoneTranslator,
  television: boolean,
  play: (play: Play) => Promise<void>,
) => ({
  ...(television ? tv : phone),
  render: () => (
    <Serie
      television={television}
      plays={false}
      series={{ ...LONG, seasons, translator }}
    />
  ),
  // Before it is drawn: the cards in sight ask right away.
  beforeEach: () => {
    sent.length = 0
    asked.clear()
    waiting = []
  },
  play: async (page: Play) => {
    const episodes = television ? 'Episódios' : 'Escolher episódio'
    await find('[role=button]', episodes)
    await pressing(page.userEvent)(episodes)
    await play(page)
  },
})

const has = (words: string) => document.body.textContent.includes(words)
const says = (words: string) =>
  settles(() => {
    if (!has(words)) throw new Error('Not said: ' + words)
  })
const silent = (words: string) => {
  if (has(words)) throw new Error('Said: ' + words)
}
const button = (words: string) =>
  [...document.querySelectorAll('[role=button]')].some((node) =>
    (node.getAttribute('aria-label') ?? node.textContent).startsWith(words),
  )

/** No press, the name as it was, and the original one press away. */
const translated = async ({ userEvent }: Play) => {
  const press = pressing(userEvent)
  await says('Tradução automática · ' + portuguese(250))
  await says('T1:E250 · Légua 250')
  await press('Ver original: T1:E250')
  await says('Em inglês · ' + english(250))
  await press('Ver tradução: T1:E250')
  await says('Tradução automática · ' + portuguese(250))
  // The far ones were never before her.
  if (asked.size > 20 || asked.has(1) || asked.has(291))
    throw new Error(`Asked for ${asked.size}`)
}

/** Nothing leaves the phone until she presses. */
const elsewhere = async ({ userEvent }: Play) => {
  const press = pressing(userEvent)
  await says('Em inglês · ' + english(250))
  silent('Tradução automática')
  await press('Detalhes de T1:E250')
  await find('[role=button]', 'Traduzir no Google Tradutor: T1:E250')
  if (sent.length) throw new Error('It left by itself')
  await press('Traduzir no Google Tradutor: T1:E250')
  if (sent.join() !== english(250)) throw new Error('Sent ' + sent.join())
}

/** The TV opens no other app. */
const alone = async () => {
  await says('Em inglês · ' + english(250))
  silent('Tradução automática')
  if (button('Traduzir')) throw new Error('A way out of the TV')
}

const failed = async ({ userEvent }: Play) => {
  const press = pressing(userEvent)
  await press('Detalhes de T1:E250')
  await says('A tradução não funcionou.')
  await says('Em inglês · ' + english(250))
  await find('[role=button]', 'Traduzir: T1:E250')
}
const failedOnPhone = async (page: Play) => {
  await failed(page)
  await find('[role=button]', 'Traduzir no Google Tradutor: T1:E250')
}
const failedOnTv = async (page: Play) => {
  await failed(page)
  if (button('Traduzir no Google')) throw new Error('A way out of the TV')
}

/** Another range takes the cards before the first ones are done: those are
 * cancelled, and what comes late of them is on no card. */
const changes = async ({ userEvent }: Play) => {
  const press = pressing(userEvent)
  await settles(() => {
    if (!asked.has(250)) throw new Error('T1:E250 was not asked for')
  })
  const late = waiting
  waiting = []
  await press('Escolher faixa de episódios. Episódios 201 a 291')
  await press('Episódios 1 a 100')
  await settles(() => {
    if (!asked.has(1)) throw new Error('T1:E1 was not asked for')
    if (!asked.get(250)!.aborted) throw new Error('T1:E250 goes on')
  })
  for (const done of late) done()
  await says('Em inglês · ' + english(1))
  silent('Tradução automática')
  for (const done of waiting) done()
  await says('Tradução automática · ' + portuguese(1))
  silent(portuguese(250))
}

export const PhoneInstalled = on(installed, false, translated)
export const PhoneMissing = on(missing, false, elsewhere)
export const PhoneFailed = on(failing, false, failedOnPhone)
export const PhoneChanges = on(slow, false, changes)
export const TvInstalled = on(installed, true, translated)
export const TvMissing = on(missing, true, alone)
export const TvFailed = on(failing, true, failedOnTv)
export const TvChanges = on(slow, true, changes)
