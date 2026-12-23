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

/** One height for every card, the ⋯ beside the title with a thumb's
 * target, and nothing of it over the poster. */
export function evenCards(canvas: HTMLElement, cards: string) {
  const all = [...canvas.querySelectorAll(cards)]
  check(all.length > 1, 'No shelf to measure')
  const heights = new Set(all.map((card) => Math.round(box(card).height)))
  check(heights.size === 1, 'The cards are ' + [...heights].join(', '))
  for (const card of all) {
    const menu = dotsOf(card)
    check(!!menu, 'A card has no ⋯')
    const { top, height } = box(menu!)
    // The poster is 2:3, inside the card's own padding.
    const inset = parseFloat(getComputedStyle(card).paddingLeft)
    const ring = parseFloat(getComputedStyle(card).borderLeftWidth)
    const edge = inset + ring
    const poster = box(card).top + edge + (box(card).width - 2 * edge) * 1.5
    check(top >= poster - 1, 'The ⋯ is over the poster')
    check(height >= 44, 'The ⋯ is ' + height + 'px tall')
  }
}
