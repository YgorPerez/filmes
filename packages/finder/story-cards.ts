// What every shelf of title cards keeps (#2940), read off the drawn page by
// the site's stories and the app's: `cards` names each card's link.

const box = (node: Element) => node.getBoundingClientRect()

function check(ok: boolean, words: string) {
  if (!ok) throw new Error(words)
}

/** The ⋯ of a card, beside its link or around it. */
function dotsOf(card: Element) {
  const beside = card.parentElement!
  const dots = '[aria-label^="Opções: "]'
  return beside.querySelector(dots) ?? beside.parentElement!.querySelector(dots)
}

function evenHeights(canvas: HTMLElement, cards: string) {
  const all = [...canvas.querySelectorAll(cards)]
  check(all.length > 1, 'No shelf to measure')
  const heights = new Set(all.map((card) => Math.round(box(card).height)))
  check(heights.size === 1, 'The cards are ' + [...heights].join(', '))
  return all
}

/** What stands between the card's edge and its poster. */
function edgeOf(card: Element) {
  const { paddingLeft, borderLeftWidth } = getComputedStyle(card)
  return parseFloat(paddingLeft) + parseFloat(borderLeftWidth)
}

/** One height for every card, the ⋯ beside the title with a thumb's
 * target, and nothing of it over the poster. */
export function evenCards(canvas: HTMLElement, cards: string) {
  for (const card of evenHeights(canvas, cards)) {
    const menu = dotsOf(card)
    check(!!menu, 'A card has no ⋯')
    const { top, height } = box(menu!)
    // The poster is 2:3, inside the card's own padding.
    const edge = edgeOf(card)
    const poster = box(card).top + edge + (box(card).width - 2 * edge) * 1.5
    check(top >= poster - 1, 'The ⋯ is over the poster')
    check(height >= 44, 'The ⋯ is ' + height + 'px tall')
  }
}

/** On the TV: one height for every card, no ⋯, and a title that may go as far
 * as the poster does (#3423). */
export function cardsWithoutDots(canvas: HTMLElement, cards: string) {
  for (const card of evenHeights(canvas, cards)) {
    check(!dotsOf(card), 'A card has a ⋯')
    // The title is the first line of the caption, over the year.
    const title = [...card.querySelectorAll('*')].filter(
      (node) => getComputedStyle(node).whiteSpace === 'nowrap',
    )[0]
    check(!!title, 'A card has no title')
    const room = parseFloat(getComputedStyle(title!).paddingRight)
    const short = box(card).right - edgeOf(card) - (box(title!).right - room)
    check(short < 1, 'The title stops ' + short + 'px before the poster')
  }
}
