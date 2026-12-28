import { useState, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { LONG, LONGER, LONGEST, LOOKED_FOR, Serie } from './serie.stories'
import { find, press as pressing, settles, type Play } from './story-press'
import { columnLine, opensBeside, remoteOnLine } from './story-columns'
import { onScreen } from './story-fit'
import { goBack, line, remote, remoteOn } from './story-title-list'
import { StoryFrame } from './story-frame'
import { FontScale } from './story-react-native'
import { phone } from './story-rooms'
import { ANA, longSynopsis } from './story-titles'

// The page of a Série de TV with one Temporada of 291 Episódios, on the phone's
// list (#3472) and on the TV's (#3473), which stands beside the Temporadas
// (#3967). What the plays ask never names one. A
// list draws few cards, may take the views of one for another and gives them in
// any order, so a play looks at where a card stands.
// She is on T1:E250.

export default {
  title: 'Screens/Temporada longa',
  parameters: { layout: 'fullscreen' },
}

/** The phone, and a button that turns it on its side. */
function Phone({ children }: { children: ReactNode }) {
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

/** A story and its play. */
const on = (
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
    ...(television ? remote : phone),
    render: () => (
      <FontScale value={fontScale}>
        {television ? <StoryFrame>{page}</StoryFrame> : <Phone>{page}</Phone>}
      </FontScale>
    ),
    play: television
      ? async (page: Page) => {
          await settles(() => void line('Parecidos'))
          await page.userEvent.click(line('Episódios'))
          await play(page)
        }
      : play,
  }
}

type Page = Play & {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
}

/** More than these is not few: the page before the list draws 42 as it opens
 * and 291 with the ones before. Some three are in sight, and the list
 * draws some more past both ends. */
const FEW = 20

/** The TV's page has no tabs (#3964). */
const theList = () =>
  document.querySelector<HTMLElement>('[data-testid="title-list"]')

/** The tabs a screen reader finds: one row of them, wherever the page is. */
function tabsRow() {
  const [row, ...more] = [
    ...document.querySelectorAll('[role=tablist]'),
  ].filter((node) => !node.closest('[aria-hidden=true]'))
  if (!row || more.length)
    throw new Error(`${row ? more.length + 1 : 0} rows of tabs`)
  return row
}

const COLUMNS = '[data-testid="columns-lines"]'

const tab = async (page: Page, name: string) => {
  if (theList()) {
    // From the content, the first Back comes to its line (#3966).
    if (
      document.querySelector(COLUMNS) &&
      !document.activeElement?.closest(COLUMNS)
    ) {
      goBack()
      await settles(() => {
        if (!document.activeElement?.closest(COLUMNS))
          throw new Error('The remote is not on a line')
      })
    }
    goBack()
    await settles(() => void line(name))
    return page.userEvent.click(line(name))
  }
  const found = [...tabsRow().querySelectorAll('[role=tab]')].find(
    (node) => node.textContent === name,
  )
  if (!found) throw new Error('No tab ' + name)
  await page.userEvent.click(found)
}

/** What scrolls the page: the one around the header, and on the TV the right
 * column (#3967). */
function scroller() {
  if (theList()) {
    const beside = document.querySelector('[data-testid="columns-content"]')
    const scroll = [...(beside?.querySelectorAll<HTMLElement>('*') ?? [])].find(
      (node) => /auto|scroll/.test(getComputedStyle(node).overflowY),
    )
    if (!scroll) throw new Error('No column scrolls')
    return scroll
  }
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

/** A button that a screen reader finds: not the copy under the bar. */
const BUTTON = '[role=button]:not([aria-hidden=true] *)'

/** Where what covers the page's top ends: the tabs, and under them the buttons
 * of the ranges, with the room around them. On the TV the buttons scroll
 * with the page. */
function cover() {
  const range = document.querySelector(
    `${BUTTON}[aria-label^="Escolher faixa"]`,
  )
  return Math.max(
    scroller().getBoundingClientRect().top,
    theList() ? 0 : tabsRow().getBoundingClientRect().bottom,
    (range?.getBoundingClientRect().bottom ?? -Infinity) + 8,
  )
}

/** The ones whose picture is in sight, under what covers the page's top. The
 * 12 is the ring's room, which the picture gives back. */
function inSight() {
  const top = cover()
  const { bottom } = scroller().getBoundingClientRect()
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

/** Whether `number` is there, and stays. */
const rests = (number: number) =>
  first(number).then(
    () => true,
    () => false,
  )

/** The tabs stand at the top of the page, and `number` whole under them. */
const under = async (number: number) => {
  await first(number)
  const top = scroller().getBoundingClientRect().top
  const row = tabsRow().getBoundingClientRect()
  const [card] = inSight()
  if (Math.abs(row.top - top) > 2)
    throw new Error(`The tabs are ${row.top - top} from the top`)
  if (card!.box.top < cover() - 12)
    throw new Error(`${number} is behind the tabs`)
}

const SCROLL_STEP = 2400

/** Scrolls as a finger does, some screens at a time, until `number` stands
 * under the tabs, and rests there. In a browser, a list that measures a card
 * goes back to the last scroll it heard of, and on a busy machine that undoes
 * the one just made (#4811). A phone keeps it. So she scrolls again. */
async function scrollTo(number: number) {
  let on = 0
  let looks = 0
  for (let i = 0; i < 200; i++) {
    if (!inSight().length) await new Promise(requestAnimationFrame)
    const sight = inSight()
    const card = sight.find((item) => item.number === number)
    if (card) {
      scroller().scrollTop += card.box.top - cover() - 16
      if (++looks > 3 || (await rests(number))) return first(number)
      continue
    }
    // None: what is over the cards is all she sees.
    on = sight[0]?.number ?? on
    const away = number - on
    scroller().scrollTop +=
      Math.sign(away) *
      Math.min(SCROLL_STEP, Math.max(200, Math.abs(away) * 200))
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
/** The range before that one. */
const MORE = 'Ver os 100 episódios anteriores'
const LATER = 'Recolher os anteriores'

const inRange = (from: number, to: number) =>
  `Escolher faixa de episódios. Episódios ${from} a ${to}`
const IN_HERS = inRange(201, 291)

/** `number` is the first card there is. */
const starts = (number: number) =>
  settles(() => {
    if (cards()[0]?.number !== number)
      throw new Error(`From ${cards()[0]?.number}, not ${number}`)
    few()
  })

/** The page's end, with `number` the last card there is. */
const ends = (number: number) =>
  settles(() => {
    // A single jump can land while FlashList ignores scroll events after a
    // range change. Setting the same offset again sends no event (#4176).
    const page = scroller()
    page.scrollTop += SCROLL_STEP
    if (page.scrollTop + page.clientHeight < page.scrollHeight - 1)
      throw new Error('Still scrolling')
    if (cards().at(-1)?.number !== number)
      throw new Error(`To ${cards().at(-1)?.number}, not ${number}`)
    few()
  })

/** Her next Episódio first, the ones before it a range at a time, right there,
 * and back, and the last at the page's end: a few cards all along. */
async function opens(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await starts(250)
  const button = await find('[role=button]', EARLIER)
  await reaches(button)
  const { top } = button.getBoundingClientRect()
  const stands = async (words: string) => {
    const now = (await find('[role=button]', words)).getBoundingClientRect()
    if (Math.abs(now.top - top) > 2)
      throw new Error(`${words} moved ${now.top - top}`)
  }
  await click(EARLIER)
  await starts(201)
  await stands(MORE)
  await click(MORE)
  await starts(101)
  await stands(MORE)
  await click(MORE)
  await starts(1)
  await stands(LATER)
  await click(LATER)
  await starts(250)
  await ends(291)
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
  await find(BUTTON, IN_HERS)
  await under(250)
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
  await find('[role=button]', MORE)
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
      // A seen episode expands in place without a menu.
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
  const details = 'Detalhes de T1:E249'
  await click(details)
  await settles(() => {
    const seen = cards().find((card) => card.number === 249)
    if (!seen) throw new Error('Lost T1:E249')
    const card = whole(seen.play)
    if (
      !card.textContent.includes('Recolher detalhes') ||
      document.querySelector('[role=dialog]')
    )
      throw new Error('The synopsis did not expand in the card')
    const text = [...card.querySelectorAll<HTMLElement>('*')].find(
      (node) =>
        !node.childElementCount && node.textContent === longSynopsis(249),
    )
    if (!text) throw new Error('No synopsis')
    if (text.scrollHeight > text.clientHeight)
      throw new Error('It is cut, with nowhere to read it')
  })
  await click(details)
  await scrollTo(252)
  await click('Mais sobre T1:E252')
  await flick()
  await settles(few)
  await find('[role=dialog] *', longSynopsis(252))
}

/** Opens the ranges and picks one: its first card is the first. */
async function picks(page: Page, open: string, from: number, to: number) {
  await page.userEvent.click(await find(BUTTON, open))
  await pressing(page.userEvent)(`Episódios ${from} a ${to}`)
  await find(BUTTON, inRange(from, to))
  await starts(from)
  await settles(() => {
    if (document.querySelector('[aria-label^="Episódios "]'))
      throw new Error('The ranges are still open')
  })
}

/** Another range is two presses away. The list goes on past its end, the button
 * says the one before her, and Escolher episódio goes back to hers. */
async function ranges(page: Page) {
  await ready(page)
  await picks(page, IN_HERS, 1, 100)
  await scrollTo(110)
  await find(BUTTON, inRange(101, 200))
  await scrollTo(90)
  await find(BUTTON, inRange(1, 100))
  await ends(291)
  await find(BUTTON, IN_HERS)
  if (theList()) await tab(page, 'Episódios')
  else await pressing(page.userEvent)('Escolher episódio')
  await settles(() => {
    if (!inSight().some(({ number }) => number === 250))
      throw new Error('T1:E250 is not in sight')
    few()
  })
}

/** After three ranges in a row, a button goes on to the next, and from the last
 * one to the next Temporada. */
async function goesOn(page: Page) {
  await ready(page)
  const click = pressing(page.userEvent)
  await picks(page, inRange(201, 300), 1, 100)
  await ends(300)
  await click('Ver os episódios 301 a 350')
  await starts(301)
  await find(BUTTON, inRange(301, 350))
  await ends(350)
  await click('Ir para a Temporada 2')
  if (theList()) {
    // The Temporadas are at the left, and the remote goes on in the next one.
    await opensBeside('Temporada 2, 3 episódios', 'T2:E1')
    await remoteOn('Reproduzir T2:E1')
  } else await find(BUTTON, 'Escolher temporada. Temporada 2')
  await starts(1)
  await ends(3)
  if (document.querySelector('[aria-label^="Escolher faixa"]'))
    throw new Error('Three Episódios have ranges')
}

/** Vi até aqui on the last card of a range leaves her on it, though her next
 * Episódio is in the range after. */
async function marksLast(page: Page) {
  await page.canvas.findByText('Assistir T1:E1')
  const click = pressing(page.userEvent)
  await picks(page, IN_HERS, 101, 200)
  await scrollTo(200)
  await click('Mais sobre T1:E200')
  await click(`Vi até aqui, T1:E200, ${ANA.name}`)
  await closes()
  await page.canvas.findByText('Assistir T1:E201')
  await first(200)
}

const noPlay = { plays: false }
const large = { fontScale: 2 }
const lookedFor = { series: LOOKED_FOR }
const longer = { series: LONGER }

export const Opens = on(opens)
export const Chooses = on(chooses)
export const LooksFor = on(looksFor, lookedFor)
export const Ranges = on(ranges)
export const GoesOn = on(goesOn, longer)
export const MarksLast = on(marksLast, lookedFor)
export const Marks = on(marks)
export const ChangesTabs = on(changesTabs)
export const Turns = on(turns)
export const LargeText = on(largeText, large)
export const KeepsItsOwn = on(keepsItsOwn, noPlay)
export const Synopsis = on(synopsis, noPlay)

/** The line Episódios, with its row far from what is drawn: it comes, whole. */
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
  await tab(page, 'Episódios')
  await comes()
  await tab(page, 'Sobre')
  await tab(page, 'Episódios')
  await comes()
}

/** The remote held Down and then Up, from card to card. A browser does not
 * choose the next one as Android does: the play takes the nearest one drawn,
 * so what it proves is that there is one, and that
 * the card with the focus is never taken from under it. */
async function walks(page: Page) {
  await ready(page)
  await pressing(page.userEvent)(EARLIER)
  await settles(few)
  // It opens on hers; the ones she opened are still over it.
  await settles(() => {
    scroller().scrollTop = 0
    if (cards()[0]?.number !== 201) throw new Error('Not from the first')
  })
  let on = 201
  const reach = async (number: number) => {
    const drawn = () => cards().find((item) => item.number === number)
    // react-native-web tells a scroll at most each 16 ms, and the last one once
    // the page rests; Android tells each.
    for (let i = 0; i < 60 && !drawn(); i++)
      await new Promise(requestAnimationFrame)
    const card = drawn()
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
  await settles(few)
  // It opens on hers; the ones she opened are still over it.
  await settles(() => {
    scroller().scrollTop = 0
    if (cards()[0]?.number !== 201) throw new Error('Not from the first')
  })
  await tab(page, 'Sobre')
  await page.canvas.findByText(
    'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
  )
}

const onTv = { television: true }
const tvNoPlay = { television: true, plays: false }

export const TvOpens = on(opens, onTv)
export const TvChooses = on(tvChooses, onTv)
export const TvRanges = on(ranges, onTv)
export const TvGoesOn = on(goesOn, { ...longer, ...onTv })
export const TvWalks = on(walks, onTv)
export const TvMarksLast = on(marksLast, { ...lookedFor, ...onTv })
export const TvMarks = on(tvMarks, onTv)
export const TvChangesTabs = on(tvTabs, onTv)
export const TvKeepsItsOwn = on(keepsItsOwn, tvNoPlay)
export const TvSynopsis = on(synopsis, tvNoPlay)

/** A Temporada of 1,180 Episódios opens on hers, the 600th, as light as the
 * others: a few cards, with its Faixas over them. */
export const TvLongest = on(
  async () => {
    await remoteOn('Reproduzir T2:E600')
    await settles(() => {
      few()
      onScreen([document.activeElement!])
    })
    await opensBeside('Temporada 2, 1.180 episódios', 'T2:E600')
    await find(BUTTON, inRange(501, 600))
    goBack()
    await remoteOnLine('Temporada 2, 1.180 episódios')
    columnLine('Temporada 1, 3 episódios').focus()
    await opensBeside('Temporada 1, 3 episódios', 'T1:E1')
  },
  { series: LONGEST, ...onTv },
)
