// The start of a long text for a card (the Feed's Resenha, #599; a title's, #3832), the same on every screen.

/** How much a card shows. */
const EXCERPT = 280

/** The start of `text`, cut at a word, with "…" when it goes on. */
export const excerpt = (text: string, size = EXCERPT): string => {
  if (text.length <= size) return text
  const cut = text.slice(0, size)
  const space = cut.lastIndexOf(' ')
  return `${(space > size / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}
