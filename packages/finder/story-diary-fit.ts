// What a poster of the Diário owes at any size (#3180), read off the page as a person sees it, on the site, the phone
// and the TV alike: her Nota on the poster, the day under it, each whole and on one line.

const NOTA = /^\d(,5)?$/
const DAY = /^((dom|seg|ter|qua|qui|sex|sáb) \d+|\d+ [a-z]{3}( \d{4})?)$/

type Line = { words: string; box: DOMRect; lines: number }

function linesIn(card: Element): Line[] {
  const found: Line[] = []
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    const tops = [...range.getClientRects()].map(({ top }) => Math.round(top))
    found.push({
      words: walker.currentNode.textContent?.trim() ?? '',
      box: range.getBoundingClientRect(),
      lines: new Set(tops).size,
    })
  }
  return found
}

/** What is wrong with a card, given what it says to a screen reader. */
function faults(card: Element): string[] {
  const label = card.getAttribute('aria-label') ?? ''
  const edge = card.getBoundingClientRect()
  const lines = linesIn(card)
  const nota = lines.find(({ words }) => NOTA.test(words))
  const day = lines.find(({ words }) => DAY.test(words))
  const wrong: string[] = []
  for (const line of [nota, day]) {
    if (!line) continue
    if (line.lines !== 1) wrong.push(`"${line.words}" breaks`)
    if (line.box.left < edge.left - 1 || line.box.right > edge.right + 1)
      wrong.push(`"${line.words}" is cut`)
  }
  if (!!nota !== label.includes('estrela')) wrong.push('the Nota')
  if (!!day === label.includes('sem data')) wrong.push('the day')
  // The poster is two by three. The app's card stands 6px off it on each side, for its focus ring.
  const foot = edge.top + edge.width * 1.5
  if (nota && nota.box.bottom > foot) wrong.push('the Nota is off the poster')
  if (day && day.box.top < foot - 18) wrong.push('the day is on the poster')
  return wrong.map((what) => `${label}: ${what}`)
}

/** Waits for the posters and fails with what does not fit; `min` posters at least are looked at. */
export async function diaryFits(min = 6) {
  let cards: Element[] = []
  for (let i = 0; i < 90 && cards.length < min; i++) {
    await new Promise(requestAnimationFrame)
    cards = [...document.querySelectorAll('[aria-label]')].filter((node) =>
      /, (\d+ [a-z]{3} \d{4}|sem data)/.test(
        node.getAttribute('aria-label') ?? '',
      ),
    )
  }
  if (cards.length < min) throw new Error(`Only ${cards.length} posters`)
  await document.fonts.ready
  const wrong = cards.flatMap(faults)
  if (wrong.length > 0) throw new Error(wrong.join('\n'))
}
