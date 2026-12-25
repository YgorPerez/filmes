import { useState, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { LONG, LOOKED_FOR, Serie } from './serie.stories'
import { find, press as pressing, settles, type Play } from './story-press'
import { StoryFrame } from './story-frame'
import { FontScale } from './story-react-native'
import { phone, tv } from './story-rooms'
import { ANA, longSynopsis } from './story-titles'
import { FlashTitleList } from './title-list-flash'
import { LegendTitleList } from './title-list-legend'
import { OwnTitleList } from './title-list-own'
import { TITLE_LISTS, TitleListContext } from './use-title-list'

// The page of a Série de TV with one Temporada of 291 Episódios, on a list: the
// phone's (#3472), each story once for each library behind it, and the TV's
// (#3473), once on our own list and once on the one the phone has. What they
// ask never names one. A list draws few cards, takes the views of one for
// another and gives them in any order, so a play looks at where a card stands.
// She is on T1:E250, and the page shows her range alone, 201 to 291 (#3475).

export default {
  title: 'Screens/Temporada longa',
  parameters: { layout: 'fullscreen' },
}

const LISTS = {
  flash: FlashTitleList,
  legend: LegendTitleList,
  own: OwnTitleList,
  phones: TITLE_LISTS.phone,
}

/** The phone, and a button that turns it on its side. */
function Turns({ children }: { children: ReactNode }) {
  const [side, turn] = useState(false)
  return (
    <View style={{ width: side ? 915 : 412 }}>
      <StoryFrame>{children}</StoryFrame>
      <Pressable
        accessibilityRole="button"
        onPress={() => turn(!side)}
        style={{ position: 'absolute', bottom: 0 }}
      >
        <Text>Virar o celular</Text>
      </Pressable>
    </View>
  )
}

/** A story and its play, on one library. */
const on = (
  list: keyof typeof LISTS,
  play: (page: Page) => Promise<void>,
  {
    series = LONG,
    plays = true,
    fontScale = 1,
    television = false,
  }: {
    series?: typeof LONG
    plays?: boolean
    fontScale?: number
    television?: boolean
  } = {},
) => {
  const page = <Serie television={television} series={series} plays={plays} />
  return {
    ...(television ? tv : phone),
    render: () => (
      <TitleListContext value={{ phone: LISTS[list], tv: LISTS[list] }}>
        <FontScale value={fontScale}>
          {television ? <StoryFrame>{page}</StoryFrame> : <Turns>{page}</Turns>}
        </FontScale>
      </TitleListContext>
    ),
    play,
  }
}

type Page = Play & {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
}

/** More than these is not few: the page before the list draws 42 as it opens
 * and 91 with the ones before. Some three are in sight, and each library
 * draws some more past both ends. */
const FEW = 20

/** The tabs a screen reader finds: one row of them, wherever the page is. */
function tabsRow() {
  const [row, ...more] = [
    ...document.querySelectorAll('[role=tablist]'),
  ].filter((node) => !node.closest('[aria-hidden=true]'))
  if (!row || more.length)
    throw new Error(`${row ? more.length + 1 : 0} rows of tabs`)
  return row
}

const tab = async (page: Page, name: string) => {
  const found = [...tabsRow().querySelectorAll('[role=tab]')].find(
    (node) => node.textContent === name,
  )
  if (!found) throw new Error('No tab ' + name)
  await page.userEvent.click(found)
}

/** What scrolls the page: the one around the header. */
function scroller() {
  let node = document.querySelector<HTMLElement>('[role=tablist]')
  while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY))
    node = node.parentElement
  if (!node) throw new Error('Nothing scrolls')
  return node
}

/** The cards the page has drawn, from the top down, by the Episódio each says
 * it plays. */
const cards = () =>
  [...document.querySelectorAll<HTMLElement>('[aria-label^="Reproduzir "]')]
    .map((play) => ({
      number: Number(/:E(\d+)/.exec(play.getAttribute('aria-label')!)?.[1]),
      play,
      box: play.getBoundingClientRect(),
    }))
    .sort((a, b) => a.box.top - b.box.top)

/** The ones whose picture is in sight, under the tabs, which on the TV scroll
 * with the page. The 12 is the ring's room, which the picture gives back. */
function inSight() {
  const page = scroller().getBoundingClientRect()
  const top = Math.max(page.top, tabsRow().getBoundingClientRect().bottom)
  const { bottom } = page
  return cards().filter(
    ({ box }) => box.bottom > top + 12 && box.top < bottom - 12,
  )
}

function few() {
  const { length } = cards()
  if (!length || length > FEW) throw new Error(`${length} cards drawn`)
}

/** `number` is the first card in sight, and few are drawn. */
const first = (number: number) =>
  settles(() => {
    const [card] = inSight()
    if (card?.number !== number)
      throw new Error(`On ${card?.number}, not ${number}`)
    few()
  })

/** The tabs stand at the top of the page, and `number` whole under them. */
const under = async (number: number) => {
  await first(number)
  const top = scroller().getBoundingClientRect().top
  const row = tabsRow().getBoundingClientRect()
  const [card] = inSight()
  if (Math.abs(row.top - top) > 2)
    throw new Error(`The tabs are ${row.top - top} from the top`)
  if (card!.box.top < row.bottom - 12)
    throw new Error(`${number} is behind the tabs`)
}

/** Scrolls as a finger does, some screens at a time, until `number` stands
 * under the tabs. */
async function scrollTo(number: number) {
  let on = 0
  for (let i = 0; i < 200; i++) {
    if (!inSight().length) await new Promise(requestAnimationFrame)
    const sight = inSight()
    const card = sight.find((item) => item.number === number)
    if (card) {
      scroller().scrollTop +=
        card.box.top -
        Math.max(
          scroller().getBoundingClientRect().top,
          tabsRow().getBoundingClientRect().bottom,
        ) -
        16
      return first(number)
    }
    // None: what is over the cards is all she sees.
    on = sight[0]?.number ?? on
    const away = number - on
    scroller().scrollTop +=
      Math.sign(away) * Math.min(2400, Math.max(200, Math.abs(away) * 200))
    await new Promise(requestAnimationFrame)
  }
  throw new Error(`Never got to ${number}`)
}

/** Scrolls `piece` to the middle of the page, as she does before she presses it.
 * A press gives it a browser's focus, which scrolls to a piece out of sight, or
 * cut by the edge: a jump that no phone makes, and not the list's. */
const reaches = (piece: Element) => {
  const { top, bottom } = piece.getBoundingClientRect()
  const page = scroller().getBoundingClientRect()
  scroller().scrollTop += (top + bottom - page.top - page.bottom) / 2
  return settles(() => {
    const now = piece.getBoundingClientRect()
    if (now.top < page.top || now.bottom > page.bottom)
      throw new Error('Out of sight')
  })
}

const ready = (page: Page) => page.canvas.findByText('Assistir T1:E250')

const EARLIER = 'Ver os 49 episódios anteriores'
const LATER = 'Recolher os anteriores'

const inRange = (from: number, to: number) =>
  `Escolher faixa de episódios. Episódios ${from} a ${to}`
const IN_HERS = inRange(201, 291)

/** Her next Episódio first, the 49 before it one press away, right there and
 * back, and the last at the page's end: a few cards all along. */
async function opens(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  const starts = (number: number) =>
    settles(() => {
      if (cards()[0]?.number !== number)
        throw new Error(`From ${cards()[0]?.number}, not ${number}`)
      few()
    })
  await starts(250)
  const button = await find('[role=button]', EARLIER)
  await reaches(button)
  const { top } = button.getBoundingClientRect()
  await click(EARLIER)
  await starts(201)
  const now = (await find('[role=button]', LATER)).getBoundingClientRect().top
  if (Math.abs(now - top) > 2) throw new Error(`It moved ${now - top}`)
  await click(LATER)
  await starts(250)
  await settles(() => {
    const page = scroller()
    page.scrollTop = page.scrollHeight
    if (cards().at(-1)?.number !== 291) throw new Error('Not at the end')
    few()
  })
}

/** Escolher episódio, from the top of the page, with its row far from what is
 * drawn. */
async function chooses(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  await click('Escolher episódio')
  await under(250)
  // From another tab too.
  scroller().scrollTop = 0
  await tab(page, 'Sobre')
  await click('Escolher episódio')
  await under(250)
}

/** T1E250, which she looked for, of a series she never saw: the page opens on
 * its range, from it on. */
async function looksFor(page: Page) {
  await page.canvas.findByText('Assistir T1:E1')
  await find('[role=button]', IN_HERS)
  await first(250)
}

/** Back, which closes the sheet on the TV and the phone: a browser's Modal
 * hears Escape, once it is the one in front. */
async function closes() {
  for (let i = 0; i < 120; i++) {
    if (!document.querySelector('[role=dialog]')) return
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }))
    await new Promise(requestAnimationFrame)
  }
  throw new Error('The sheet did not close')
}

/** Vi até aqui far down leaves her there, and so does its Desfazer. */
async function marks(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await scrollTo(270)
  const at = scroller().scrollTop
  const stays = async () => {
    await first(270)
    const moved = scroller().scrollTop - at
    if (Math.abs(moved) > 2) throw new Error(`It moved ${moved}`)
  }
  await click('Mais sobre T1:E270')
  await click(`Vi até aqui, T1:E270, ${ANA.name}`)
  await closes()
  await page.canvas.findByText('Assistir T1:E271')
  await stays()
  await click('Mais sobre T1:E270')
  await click(`Desfazer Vi até aqui, T1:E270, ${ANA.name}`)
  await closes()
  await ready(page)
  await stays()
}

/** Each tab is as she left it, under the tabs that stay at the top. */
async function changesTabs(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  await scrollTo(220)
  await tab(page, 'Sobre')
  const about = await page.canvas.findByText('Roteiro')
  await settles(() => {
    if (cards().length) throw new Error('Episódios still shows')
    const { top } = scroller().getBoundingClientRect()
    const row = tabsRow().getBoundingClientRect()
    if (Math.abs(row.top - top) > 2)
      throw new Error('The tabs moved ' + (row.top - top))
    if (about.getBoundingClientRect().top < row.bottom)
      throw new Error('Sobre is not at its start')
  })
  await click('Roteiro: mais 2')
  await tab(page, 'Episódios')
  await first(220)
  await tab(page, 'Sobre')
  await page.canvas.findByText(
    'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
  )
}

/** The phone on its side, and back. */
async function turns(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  await scrollTo(220)
  await click('Virar o celular')
  await settles(() => {
    if (scroller().clientWidth < 900) throw new Error('Not on its side')
  })
  await first(220)
  await click('Virar o celular')
  await settles(() => {
    if (scroller().clientWidth > 412) throw new Error('Still on its side')
  })
  await first(220)
}

/** The largest text: no card stands on another, and her place holds. */
async function largeText(page: Page) {
  await opens(page)
  await scrollTo(270)
  await settles(() => {
    const drawn = cards()
    for (const [at, { number, play, box }] of drawn.entries()) {
      const next = drawn[at + 1]
      if (next && whole(play).getBoundingClientRect().bottom > next.box.top + 6)
        throw new Error(`${number} is over ${next.number}`)
      if (!box.height) throw new Error(`${number} has no height`)
    }
  })
}

/** All of the card that `play` is of: up to the last piece with no other. */
function whole(play: HTMLElement) {
  let node = play
  while (
    node.parentElement &&
    node.parentElement.querySelectorAll('[aria-label^="Reproduzir "]')
      .length === 1
  )
    node = node.parentElement
  return node
}

/** Back and forth over the whole page, faster than she reads. */
async function flick() {
  const { scrollHeight } = scroller()
  for (const part of [0.9, 0.2, 0.7, 0.71, 0.72, 0.1, 0.97]) {
    scroller().scrollTop = part * scrollHeight
    await new Promise(requestAnimationFrame)
  }
}

/** After that, each card says its own: its
 * name, picture, synopsis and ⋯. In a Casa that does not play, the ⋯ is there
 * only for a synopsis that is cut. */
async function keepsItsOwn(page: Page) {
  await ready(page)
  await pressing(page.userEvent)(EARLIER)
  await find('[role=button]', LATER)
  await flick()
  await settles(() => {
    few()
    if (!inSight().length) throw new Error('No card in sight')
    for (const { number, play } of cards()) {
      const card = whole(play)
      const code = 'T1:E' + number
      const says = (words: string) => card.textContent.includes(words)
      if (!says(`${code} · Légua ${number}`)) throw new Error(code + "'s name")
      if (!says(longSynopsis(number))) throw new Error(code + "'s synopsis")
      const pictures = [...card.querySelectorAll('img')].map((img) => img.src)
      const picture =
        number % 2
          ? !pictures.length && says('Episódio ' + number)
          : pictures.length === 1 && pictures[0]!.endsWith('#' + number)
      if (!picture) throw new Error(code + "'s picture")
      // Of one she saw, it is whole in the card.
      const dots = [...card.querySelectorAll('[aria-label^="Mais sobre "]')]
      const cut = number > 249 && number % 3 === 0
      if (
        dots.map((dot) => dot.getAttribute('aria-label')).join() !==
        (cut ? 'Mais sobre ' + code : '')
      )
        throw new Error(code + "'s ⋯")
    }
  })
}

/** A synopsis that two lines cut is read whole: in the sheet, which stays when
 * its card goes, or, for an Episódio with nothing to do, in the card. */
async function synopsis(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  await scrollTo(249)
  await settles(() => {
    const [seen] = inSight()
    const text = [...whole(seen!.play).querySelectorAll<HTMLElement>('*')].find(
      (node) =>
        !node.childElementCount && node.textContent === longSynopsis(249),
    )
    if (!text) throw new Error('No synopsis')
    if (text.scrollHeight > text.clientHeight)
      throw new Error('It is cut, with nowhere to read it')
  })
  await click('Mais sobre T1:E252')
  await flick()
  await settles(few)
  await find('[role=dialog] *', longSynopsis(252))
}

/** Opens the ranges and picks one: its first card is the first. */
async function picks(page: Page, open: string, from: number, to: number) {
  const click = pressing(page.userEvent)
  await click(open)
  await click(`Episódios ${from} a ${to}`)
  await find('[role=button]', inRange(from, to))
  await settles(() => {
    if (cards()[0]?.number !== from)
      throw new Error(`From ${cards()[0]?.number}, not ${from}`)
    if (document.querySelector('[aria-label^="Episódios "]'))
      throw new Error('The ranges are still open')
    few()
  })
}

const ends = (number: number) =>
  settles(() => {
    scroller().scrollTop = scroller().scrollHeight
    if (cards().at(-1)?.number !== number)
      throw new Error(`To ${cards().at(-1)?.number}, not ${number}`)
    few()
  })

/** Her range is the one open. Another is two presses away, from its first card
 * to its last, and Escolher episódio goes back to hers from there. */
async function ranges(page: Page) {
  await ready(page)
  await picks(page, IN_HERS, 1, 100)
  await ends(100)
  await pressing(page.userEvent)('Escolher episódio')
  await find('[role=button]', IN_HERS)
  await settles(() => {
    if (!inSight().some(({ number }) => number === 250))
      throw new Error('T1:E250 is not in sight')
    few()
  })
}

/** Vi até aqui on the last card of a range leaves her on it, though her next
 * Episódio is in the range after. */
async function marksLast(page: Page) {
  await page.canvas.findByText('Assistir T1:E1')
  const click = pressing(page.userEvent)
  await picks(page, IN_HERS, 101, 200)
  await ends(200)
  await click('Mais sobre T1:E200')
  await click(`Vi até aqui, T1:E200, ${ANA.name}`)
  await closes()
  await page.canvas.findByText('Assistir T1:E201')
  await find('[role=button]', inRange(101, 200))
  if (cards().at(-1)?.number !== 200) throw new Error('T1:E200 left')
}

const noPlay = { plays: false }
const large = { fontScale: 2 }
const lookedFor = { series: LOOKED_FOR }

export const LegendOpens = on('legend', opens)
export const LegendChooses = on('legend', chooses)
export const LegendLooksFor = on('legend', looksFor, lookedFor)
export const LegendRanges = on('legend', ranges)
export const LegendMarksLast = on('legend', marksLast, lookedFor)
export const LegendMarks = on('legend', marks)
export const LegendChangesTabs = on('legend', changesTabs)
export const LegendTurns = on('legend', turns)
export const LegendLargeText = on('legend', largeText, large)
export const LegendKeepsItsOwn = on('legend', keepsItsOwn, noPlay)
export const LegendSynopsis = on('legend', synopsis, noPlay)

export const FlashOpens = on('flash', opens)
export const FlashChooses = on('flash', chooses)
export const FlashLooksFor = on('flash', looksFor, lookedFor)
export const FlashRanges = on('flash', ranges)
export const FlashMarksLast = on('flash', marksLast, lookedFor)
export const FlashMarks = on('flash', marks)
export const FlashChangesTabs = on('flash', changesTabs)
export const FlashTurns = on('flash', turns)
export const FlashLargeText = on('flash', largeText, large)
export const FlashKeepsItsOwn = on('flash', keepsItsOwn, noPlay)
export const FlashSynopsis = on('flash', synopsis, noPlay)

/** Escolher episódio, with its row far from what is drawn: it comes, whole. */
async function tvChooses(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  const comes = () =>
    settles(() => {
      few()
      const card = cards().find(({ number }) => number === 250)
      const { top, bottom } = scroller().getBoundingClientRect()
      if (!card || card.box.top < top || card.box.bottom > bottom)
        throw new Error('T1:E250 is not in sight')
    })
  await click('Escolher episódio')
  await comes()
  scroller().scrollTop = 0
  await tab(page, 'Sobre')
  await click('Escolher episódio')
  await comes()
}

/** The remote held Down and then Up, from card to card. A browser does not
 * choose the next one as Android does: the play takes the nearest one drawn,
 * so what it proves is that there is one, a frame after each step, and that
 * the card with the focus is never taken from under it. */
async function walks(page: Page) {
  await ready(page)
  await pressing(page.userEvent)(EARLIER)
  await find('[role=button]', LATER)
  await settles(few)
  let on = 201
  const reach = async (number: number) => {
    const card = cards().find((item) => item.number === number)
    if (!card) throw new Error(`${number} is not there from ${on}`)
    card.play.focus()
    on = number
    await new Promise(requestAnimationFrame)
    const has = cards().find(({ play }) => play === document.activeElement)
    if (has?.number !== number)
      throw new Error(`The focus is on ${has?.number}, not on ${number}`)
    few()
  }
  for (let number = 201; number <= 260; number++) await reach(number)
  for (let number = 259; number > 200; number--) await reach(number)
  // The page may go without the remote: it stays on its card, out of sight.
  scroller().scrollTop = scroller().scrollHeight
  await settles(() => {
    if (cards().at(-1)?.number !== 291) throw new Error('Not at the end')
    const has = cards().find(({ play }) => play === document.activeElement)
    if (has?.number !== 201) throw new Error('The focus left with its card')
    few()
  })
}

/** The ⋯ of a card far down takes the remote back after Vi até aqui and after
 * its Desfazer, with the page where it was. */
async function tvMarks(page: Page) {
  await marks(page)
  await settles(() => {
    const has = document.activeElement?.getAttribute('aria-label')
    if (has !== 'Mais sobre T1:E270') throw new Error('The focus is on ' + has)
  })
}

/** What she opened in a tab is as she left it. */
async function tvTabs(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await click(EARLIER)
  await tab(page, 'Sobre')
  await click('Roteiro: mais 2')
  await tab(page, 'Episódios')
  await settles(() => {
    if (cards()[0]?.number !== 201) throw new Error('Not from the first')
    few()
  })
  await tab(page, 'Sobre')
  await page.canvas.findByText(
    'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
  )
}

const onTv = { television: true }
const tvNoPlay = { television: true, plays: false }

export const TvOwnOpens = on('own', opens, onTv)
export const TvOwnChooses = on('own', tvChooses, onTv)
export const TvOwnRanges = on('own', ranges, onTv)
export const TvOwnWalks = on('own', walks, onTv)
export const TvOwnMarksLast = on('own', marksLast, {
  ...lookedFor,
  ...onTv,
})
export const TvOwnMarks = on('own', tvMarks, onTv)
export const TvOwnChangesTabs = on('own', tvTabs, onTv)
export const TvOwnKeepsItsOwn = on('own', keepsItsOwn, tvNoPlay)
export const TvOwnSynopsis = on('own', synopsis, tvNoPlay)

export const TvPhonesOpens = on('phones', opens, onTv)
export const TvPhonesChooses = on('phones', tvChooses, onTv)
export const TvPhonesRanges = on('phones', ranges, onTv)
export const TvPhonesWalks = on('phones', walks, onTv)
export const TvPhonesMarks = on('phones', tvMarks, onTv)
